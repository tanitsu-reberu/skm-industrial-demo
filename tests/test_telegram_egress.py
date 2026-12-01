import contextlib
import importlib.util
import io
import os
from pathlib import Path
import socket
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("skm_egress_relay", Path(__file__).parents[1] / "scripts/telegram/egress-connect.py")
relay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(relay)


class RelayTests(unittest.TestCase):
    def test_binary_transparency_backpressure_and_eof(self):
        sender, incoming = socket.socketpair()
        outgoing, receiver = socket.socketpair()
        remote, peer = socket.socketpair()
        errors = []
        data = bytes(range(256)) * 2048

        def pump():
            try:
                relay.pump(remote, incoming, outgoing, idle_timeout=3, lifetime=8, max_buffer=128)
            except Exception as error:
                errors.append(error)

        def echo():
            while True:
                chunk = peer.recv(91)
                if not chunk:
                    peer.shutdown(socket.SHUT_WR)
                    return
                peer.sendall(chunk)

        def produce():
            sender.sendall(data)
            sender.shutdown(socket.SHUT_WR)

        threads = [threading.Thread(target=target, daemon=True) for target in (pump, echo, produce)]
        try:
            for thread in threads:
                thread.start()
            time.sleep(0.03)  # Deliberately hold the output consumer back.
            receiver.settimeout(8)
            result = bytearray()
            while len(result) < len(data):
                result.extend(receiver.recv(min(8192, len(data) - len(result))))
            self.assertEqual(bytes(result), data)
            for thread in threads:
                thread.join(3)
                self.assertFalse(thread.is_alive())
            self.assertEqual(errors, [])
        finally:
            for connection in (sender, incoming, outgoing, receiver, remote, peer):
                connection.close()

    def test_idle_deadline(self):
        sockets = [socket.socketpair() for _ in range(3)]
        try:
            start = time.monotonic()
            with self.assertRaisesRegex(relay.RelayError, "deadline"):
                relay.pump(sockets[0][0], sockets[1][0], sockets[2][0], idle_timeout=0.05, lifetime=1)
            self.assertLess(time.monotonic() - start, 0.5)
        finally:
            for pair in sockets:
                for connection in pair:
                    connection.close()

    def test_only_fixed_global_ipv4_destination(self):
        answer = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("149.154.166.110", 443))]
        connection = mock.MagicMock()
        with mock.patch.object(socket, "getaddrinfo", return_value=answer) as dns, mock.patch.object(socket, "socket", return_value=connection):
            self.assertIs(relay.connect_remote(), connection)
        dns.assert_called_once_with("api.telegram.org", 443, socket.AF_INET, socket.SOCK_STREAM)
        connection.connect.assert_called_once_with(("149.154.166.110", 443))
        self.assertLessEqual(connection.settimeout.call_args.args[0], 8)

    def test_dns_private_ssrf_and_unavailable_are_rejected(self):
        for address in ("127.0.0.1", "10.1.1.1", "169.254.169.254", "192.168.0.1"):
            answer = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (address, 443))]
            with mock.patch.object(socket, "getaddrinfo", return_value=answer), mock.patch.object(socket, "socket") as connect:
                with self.assertRaises(relay.RelayError):
                    relay.connect_remote()
                connect.assert_not_called()
        with mock.patch.object(socket, "getaddrinfo", side_effect=OSError("sensitive DNS error")):
            with self.assertRaises(relay.RelayError):
                relay.connect_remote()

    def test_dns_timeout_is_bounded(self):
        def slow(*_args):
            time.sleep(0.15)
            return []
        with mock.patch.object(socket, "getaddrinfo", side_effect=slow):
            start = time.monotonic()
            with self.assertRaises(relay.RelayError):
                relay.connect_remote(timeout=0.02)
            self.assertLess(time.monotonic() - start, 0.1)
        time.sleep(0.16)  # Let this synthetic daemon finish before patch teardown effects.

    def test_forced_command_denies_shell_arguments_and_says_nothing_on_stdout(self):
        for command in ("", "sh", "relay-v1;sh", "relay-v1 api.example:443", "scp -t /tmp/x"):
            stdout, stderr = io.StringIO(), io.StringIO()
            with mock.patch.dict(os.environ, {"SSH_ORIGINAL_COMMAND": command}), mock.patch.object(sys, "argv", ["relay.py"]), \
                    mock.patch.object(relay, "connect_remote") as connect, contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                self.assertEqual(relay.main(), 1)
                connect.assert_not_called()
            self.assertEqual(stdout.getvalue(), "")
            self.assertEqual(stderr.getvalue(), "egress_unavailable\n")

    @unittest.skipUnless(os.name == "posix" and hasattr(os, "geteuid") and os.geteuid() == 0, "Linux root-owned inode/lock test")
    def test_two_slots_locked_inodes_and_release(self):
        with tempfile.TemporaryDirectory(prefix="skm-slot-test-", dir=str(Path.home())) as directory:
            for n in range(2):
                Path(directory, str(n)).touch(mode=0o640)
            with mock.patch.object(relay, "SLOT_DIR", directory):
                first, second = relay.acquire_slot(), relay.acquire_slot()
                try:
                    with self.assertRaisesRegex(relay.RelayError, "capacity"):
                        relay.acquire_slot()
                    os.close(first)
                    first = relay.acquire_slot()
                finally:
                    os.close(first)
                    os.close(second)


if __name__ == "__main__":
    unittest.main()
