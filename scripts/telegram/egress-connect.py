#!/usr/bin/env python3
"""Forced raw TCP relay. No destination or command is accepted from stdin."""
import ipaddress
import os
import queue
import selectors
import socket
import stat
import sys
import threading
import time
from typing import IO, Literal

HOST = "api.telegram.org"
PORT = 443
SLOT_DIR = "/var/lib/skm-tg-egress/slots"


class RelayError(Exception):
    pass


def connect_remote(timeout=8):
    deadline = time.monotonic() + timeout
    resolved: queue.Queue[list[
        tuple[Literal[socket.AddressFamily.AF_INET], socket.SocketKind, int, str, tuple[str, int]]
        | tuple[Literal[socket.AddressFamily.AF_INET6], socket.SocketKind, int, str,
                tuple[str, int, int, int] | tuple[int, bytes]]
    ] | None] = queue.Queue(maxsize=1)

    def lookup():
        try:
            resolved.put(socket.getaddrinfo(HOST, PORT, socket.AF_INET, socket.SOCK_STREAM))
        except OSError:
            resolved.put(None)

    threading.Thread(target=lookup, daemon=True).start()
    try:
        answers = resolved.get(timeout=max(0.001, deadline - time.monotonic()))
    except queue.Empty as error:
        raise RelayError("dns_deadline") from error
    if not answers:
        raise RelayError("dns_unavailable")
    addresses = list(dict.fromkeys(item[4][0] for item in answers))
    if not addresses or any(not ipaddress.ip_address(a).is_global for a in addresses):
        raise RelayError("destination_denied")
    for address in addresses[:4]:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        remote = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            remote.settimeout(remaining)
            remote.connect((address, PORT))
            return remote
        except OSError:
            remote.close()
    raise RelayError("connect_unavailable")


def acquire_slot():
    import fcntl  # Linux runtime only; no fallback to an unlocked relay.
    for number in range(2):
        fd = os.open(f"{SLOT_DIR}/{number}", os.O_RDONLY | os.O_NOFOLLOW)
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
            os.close(fd)
            raise RelayError("slot_configuration")
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return fd
        except BlockingIOError:
            os.close(fd)
    raise RelayError("capacity")


def _read(stream, size):
    return stream.recv(size) if isinstance(stream, socket.socket) else os.read(stream.fileno(), size)


def _write(stream, data):
    return stream.send(data) if isinstance(stream, socket.socket) else os.write(stream.fileno(), data)


def pump(remote, incoming, outgoing, *, idle_timeout=90, lifetime=900, max_buffer=65536):
    """Bounded full-duplex pump; socket endpoints also enable real local tests."""
    if not 1 <= max_buffer <= 65536:
        raise RelayError("configuration")
    for stream in (remote, incoming, outgoing):
        if isinstance(stream, socket.socket):
            stream.setblocking(False)
        else:
            os.set_blocking(stream.fileno(), False)
    started = last_io = time.monotonic()
    to_remote, to_output = bytearray(), bytearray()
    input_open = remote_open = True
    write_closed = False
    with selectors.DefaultSelector() as selector:
        registered: dict[int, tuple[socket.socket | IO[bytes], int]] = {}
        while True:
            now = time.monotonic()
            if now - started >= lifetime or now - last_io >= idle_timeout:
                raise RelayError("deadline")
            if not remote_open and not to_output:
                return
            if not input_open and not to_remote and not write_closed:
                try:
                    remote.shutdown(socket.SHUT_WR)
                except OSError:
                    pass
                write_closed = True
            wanted: dict[int, tuple[socket.socket | IO[bytes], int]] = {}

            def want(stream, event):
                fd = stream.fileno()
                old = wanted.get(fd, (stream, 0))
                wanted[fd] = (stream, old[1] | event)

            if input_open and remote_open and len(to_remote) < max_buffer:
                want(incoming, selectors.EVENT_READ)
            if remote_open and len(to_output) < max_buffer:
                want(remote, selectors.EVENT_READ)
            if to_remote:
                want(remote, selectors.EVENT_WRITE)
            if to_output:
                want(outgoing, selectors.EVENT_WRITE)
            for fd in set(registered) - set(wanted):
                selector.unregister(fd)
            for fd, (stream, events) in wanted.items():
                if fd not in registered:
                    selector.register(stream, events)
                elif registered[fd][1] != events:
                    selector.modify(stream, events)
            registered = wanted
            delay = min(1, lifetime - (now - started), idle_timeout - (now - last_io))
            for key, events in selector.select(max(0, delay)):
                stream = key.fileobj
                try:
                    if events & selectors.EVENT_READ:
                        if stream is incoming:
                            data = _read(incoming, max_buffer - len(to_remote))
                            if data:
                                to_remote.extend(data)
                                last_io = time.monotonic()
                            else:
                                input_open = False
                        elif stream is remote:
                            data = _read(remote, max_buffer - len(to_output))
                            if data:
                                to_output.extend(data)
                                last_io = time.monotonic()
                            else:
                                remote_open = False
                    if events & selectors.EVENT_WRITE:
                        pending = to_remote if stream is remote else to_output
                        if pending:
                            count = _write(stream, pending)
                            if count <= 0:
                                raise RelayError("write_closed")
                            del pending[:count]
                            last_io = time.monotonic()
                except BlockingIOError:
                    continue


def main():
    slot = None
    remote = None
    try:
        if len(sys.argv) != 1 or os.environ.get("SSH_ORIGINAL_COMMAND") != "relay-v1":
            raise RelayError("command_denied")
        if os.name != "posix" or os.geteuid() == 0:
            raise RelayError("account_configuration")
        slot = acquire_slot()
        remote = connect_remote()
        pump(remote, sys.stdin.buffer, sys.stdout.buffer)
        return 0
    except (OSError, ValueError, RelayError):
        # Never include peer, environment, request bytes or exception contents.
        sys.stderr.write("egress_unavailable\n")
        return 1
    finally:
        if remote is not None:
            remote.close()
        if slot is not None:
            os.close(slot)


if __name__ == "__main__":
    raise SystemExit(main())
