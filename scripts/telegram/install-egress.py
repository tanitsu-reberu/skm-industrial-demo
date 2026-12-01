#!/usr/bin/env python3
"""Audited installer and public-key-only root admin. Never changes sshd/VPN."""
import argparse
import base64
import copy
from contextlib import contextmanager
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import re
import selectors
import stat
import struct
import subprocess
import sys
import tempfile
import time
import uuid
import warnings

USER = "skm_tg_egress"
HOME = Path("/var/lib/skm-tg-egress")
RELAY = Path("/usr/local/libexec/skm-tg-egress-relay.py")
ADMIN = Path("/usr/local/libexec/skm-tg-egress-admin.py")
WRAPPER = Path("/usr/local/sbin/skm-tg-egress-admin")
KEYS = HOME / ".ssh/authorized_keys"
REGISTRY = HOME / "registry.json"
MAX_GENERATION = 9223372036854775807
STAGED_SHELL = "/usr/sbin/nologin"
STAGED_EXPIRY = "1"  # Epoch day, not password expiry; creation must preserve it.


class InstallError(Exception):
    pass


def canonical_uuid(value):
    if not isinstance(value, str) or str(uuid.UUID(value)) != value.lower():
        raise InstallError("invalid_request")
    return value.lower()


def generation(value):
    if not isinstance(value, str) or not re.fullmatch(r"[1-9][0-9]{0,18}", value) or int(value) > MAX_GENERATION:
        raise InstallError("invalid_request")
    return int(value)


def public_key(value):
    if not isinstance(value, str) or len(value) > 160 or not re.fullmatch(r"ssh-ed25519 [A-Za-z0-9+/]+={0,2}", value):
        raise InstallError("invalid_key")
    encoded = value.split(" ")[1]
    try:
        raw = base64.b64decode(encoded, validate=True)
    except ValueError as error:
        raise InstallError("invalid_key") from error
    if (len(raw) != 51 or base64.b64encode(raw).decode() != encoded or raw[:4] != struct.pack(">I", 11)
            or raw[4:15] != b"ssh-ed25519" or raw[15:19] != struct.pack(">I", 32)):
        raise InstallError("invalid_key")
    fingerprint = "SHA256:" + base64.b64encode(hashlib.sha256(raw).digest()).decode().rstrip("=")
    return value, fingerprint


def empty_registry():
    return {"version": 1, "installation_id": None, "max_generation": "0", "keys": []}


def validate_registry(state):
    if not isinstance(state, dict) or set(state) != {"version", "installation_id", "max_generation", "keys"} or state["version"] != 1:
        raise InstallError("registry_invalid")
    if state["installation_id"] is not None:
        canonical_uuid(state["installation_id"])
    maximum = state["max_generation"]
    if maximum != "0":
        generation(maximum)
    if not isinstance(state["keys"], list) or len(state["keys"]) > 2:
        raise InstallError("registry_invalid")
    seen = set()
    for key in state["keys"]:
        if set(key) != {"generation", "public_key", "fingerprint", "receipt_id"}:
            raise InstallError("registry_invalid")
        gen = generation(key["generation"])
        if gen > int(maximum) or gen in seen or public_key(key["public_key"])[1] != key["fingerprint"]:
            raise InstallError("registry_invalid")
        canonical_uuid(key["receipt_id"])
        seen.add(gen)
    if state["installation_id"] is None and (maximum != "0" or state["keys"]):
        raise InstallError("registry_invalid")


def apply_request(state, action, request):
    validate_registry(state)
    if not isinstance(request, dict):
        raise InstallError("invalid_request")
    result = copy.deepcopy(state)
    if action == "status":
        if set(request) not in (set(), {"installation_id"}):
            raise InstallError("invalid_request")
        if request and canonical_uuid(request["installation_id"]) != state["installation_id"]:
            raise InstallError("installation_conflict")
        return result, {"state": "ready", "installation_id": state["installation_id"],
                        "max_generation": state["max_generation"], "keys": [
                            {"generation": k["generation"], "fingerprint": k["fingerprint"]} for k in state["keys"]]}
    fields = {"installation_id", "generation"} | ({"public_key", "receipt_id"} if action == "register" else set())
    if action not in ("register", "retire") or set(request) != fields:
        raise InstallError("invalid_request")
    installation = canonical_uuid(request["installation_id"])
    gen = generation(request["generation"])
    if state["installation_id"] not in (None, installation):
        raise InstallError("installation_conflict")
    maximum = int(state["max_generation"])
    existing = next((k for k in state["keys"] if int(k["generation"]) == gen), None)
    if action == "retire":
        if gen > maximum:
            raise InstallError("generation_conflict")
        result["keys"] = [k for k in state["keys"] if int(k["generation"]) != gen]
        return result, {"state": "retired", "generation": str(gen)}
    key, fingerprint = public_key(request["public_key"])
    receipt = canonical_uuid(request["receipt_id"])
    if gen < maximum or (gen == maximum and (not existing or existing["public_key"] != key)):
        raise InstallError("stale_generation")
    if existing:
        return result, {"state": "registered", "generation": str(gen), "fingerprint": fingerprint}
    if len(result["keys"]) >= 2 or any(k["public_key"] == key for k in result["keys"]):
        raise InstallError("capacity_or_reused_key")
    result.update(installation_id=installation, max_generation=str(gen))
    result["keys"].append({"generation": str(gen), "public_key": key, "fingerprint": fingerprint, "receipt_id": receipt})
    return result, {"state": "registered", "generation": str(gen), "fingerprint": fingerprint}


def authorized_lines(state):
    validate_registry(state)
    prefix = f'restrict,command="/usr/bin/python3 -I {RELAY.as_posix()}" '
    return "".join(prefix + k["public_key"] + " skm-telegram-egress\n" for k in state["keys"])


def secure_path(path, *, uid=0, directory=None, mode=None, gid=None):
    path = Path(path).absolute()
    # Inspect every ancestor, not just the leaf. Never follow a symlink.
    for current in reversed((path, *path.parents)):
        info = os.lstat(current)
        if stat.S_ISLNK(info.st_mode) or info.st_uid != uid or info.st_mode & 0o022:
            raise InstallError("unsafe_path")
        if current != path and not stat.S_ISDIR(info.st_mode):
            raise InstallError("unsafe_path")
    info = os.lstat(path)
    if directory is not None and stat.S_ISDIR(info.st_mode) != directory:
        raise InstallError("unsafe_path")
    if not stat.S_ISDIR(info.st_mode) and not stat.S_ISREG(info.st_mode):
        raise InstallError("unsafe_path")
    if mode is not None and stat.S_IMODE(info.st_mode) != mode:
        raise InstallError("unsafe_permissions")
    if gid is not None and info.st_gid != gid:
        raise InstallError("unsafe_permissions")


def atomic_write(path, data, mode, gid):
    path = Path(path)
    secure_path(path.parent, directory=True)
    if os.path.lexists(path):
        secure_path(path, directory=False, mode=mode, gid=gid)
    fd: int | None
    fd, temporary = tempfile.mkstemp(prefix=".skm-egress-", dir=path.parent)
    try:
        os.fchmod(fd, mode)
        os.fchown(fd, 0, gid)
        handle = os.fdopen(fd, "wb")
        fd = None
        with handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
        parent_fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            os.fsync(parent_fd)
        finally:
            os.close(parent_fd)
    finally:
        if fd is not None:
            os.close(fd)
        if os.path.lexists(temporary):
            os.unlink(temporary)


def policy_compatible(text):
    settings = dict(line.split(" ", 1) for line in text.splitlines() if " " in line)
    required = {"pubkeyauthentication": "yes", "strictmodes": "yes", "usepam": "yes"}
    if any(settings.get(k) != v for k, v in required.items()):
        raise InstallError("account_policy_unsupported")
    if settings.get("authenticationmethods", "any") not in ("any", "publickey"):
        raise InstallError("account_policy_unsupported")
    key_files = settings.get("authorizedkeysfile", "").split()
    if key_files not in ([".ssh/authorized_keys"], [".ssh/authorized_keys", ".ssh/authorized_keys2"]):
        raise InstallError("account_policy_unsupported")
    for provider in ("authorizedkeyscommand", "trustedusercakeys", "authorizedprincipalscommand", "authorizedprincipalsfile"):
        if settings.get(provider, "none") != "none":
            raise InstallError("alternative_key_authority")
    for method in ("hostbasedauthentication", "gssapiauthentication", "passwordauthentication", "kbdinteractiveauthentication"):
        if settings.get(method, "no") != "no":
            raise InstallError("alternative_authentication")
    if settings.get("permituserenvironment", "no") != "no":
        raise InstallError("account_policy_unsupported")
    # Do not try to reinterpret Match/wildcards/negation or weaken global policy.
    if any(k in settings for k in ("allowusers", "denyusers", "allowgroups", "denygroups")):
        raise InstallError("account_policy_requires_operator_verification")
    if settings.get("forcecommand", "none") != "none" or settings.get("chrootdirectory", "none") != "none":
        raise InstallError("account_policy_unsupported")


def run_fixed(args):
    result = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, timeout=10, check=False)
    if result.returncode:
        raise InstallError("preflight_failed")
    return result.stdout.decode("utf-8", errors="strict")


def preflight(client_address):
    address = ipaddress.ip_address(client_address)
    if not address.is_global:
        raise InstallError("client_address_invalid")
    context = f"user={USER},host={address},addr={address},laddr=72.56.74.74,lport=22"
    policy_compatible(run_fixed(["/usr/sbin/sshd", "-T", "-C", context]))


def shadow_api():
    # Supported NL Python3.12 API; fail BEFORE creating any account if absent.
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", DeprecationWarning)
            import spwd
        return spwd
    except ImportError as error:
        raise InstallError("account_expiry_api_unsupported") from error


def account_expiry():
    # Only the dedicated account's expiry field; never expose/log shadow data.
    return shadow_api().getspnam(USER).sp_expire


def password_aging_disabled():
    value = shadow_api().getspnam(USER)
    return all(getattr(value, name) == -1 for name in ("sp_min", "sp_max", "sp_warn", "sp_inact")) and value.sp_lstchg != 0


def account(allow_staged=False):
    import pwd
    item = pwd.getpwnam(USER)
    shells = ("/bin/sh", STAGED_SHELL) if allow_staged else ("/bin/sh",)
    if item.pw_uid == 0 or item.pw_dir != str(HOME) or item.pw_shell not in shells or set(os.getgrouplist(USER, item.pw_gid)) != {item.pw_gid}:
        raise InstallError("account_conflict")
    status = run_fixed(["/usr/bin/passwd", "-S", USER]).split()
    if len(status) < 2 or status[0] != USER or status[1] != "L":
        raise InstallError("account_password_not_locked")
    expiry = account_expiry()
    if item.pw_shell == STAGED_SHELL:
        if not allow_staged or not isinstance(expiry, int) or not 0 < expiry < int(time.time() // 86400):
            raise InstallError("staged_account_not_disabled")
    elif expiry != -1:
        raise InstallError("active_account_expiry_conflict")
    if not password_aging_disabled():
        raise InstallError("account_password_aging_conflict")
    return item


def ensure_directory(path, mode, gid):
    path = Path(path)
    if not os.path.lexists(path):
        secure_path(path.parent, directory=True)
        os.mkdir(path, mode)
        os.chown(path, 0, gid)
        os.chmod(path, mode)
    secure_path(path, directory=True, mode=mode, gid=gid)


def verify_empty_secondary(gid, create=False):
    """The only permitted secondary authority is this proven empty managed file."""
    secondary = KEYS.parent / "authorized_keys2"
    if create and not os.path.lexists(secondary):
        atomic_write(secondary, b"", 0o640, gid)
    secure_path(secondary, directory=False, mode=0o640, gid=gid)
    fd = os.open(secondary, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        info, named = os.fstat(fd), os.lstat(secondary)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_gid != gid
                or stat.S_IMODE(info.st_mode) != 0o640 or info.st_nlink != 1 or info.st_size != 0
                or (info.st_dev, info.st_ino) != (named.st_dev, named.st_ino) or os.read(fd, 1)):
            raise InstallError("secondary_keys_not_empty_or_safe")
    finally:
        os.close(fd)


@contextmanager
def registry_lock(create=True):
    """Stable inode shared by install/check and every public-key admin action."""
    import fcntl
    entry = account(allow_staged=True)
    secure_path(HOME, directory=True, mode=0o750, gid=entry.pw_gid)
    lock_path = HOME / "registry.lock"
    flags = os.O_RDWR | os.O_NOFOLLOW | (os.O_CREAT if create else 0)
    fd = os.open(lock_path, flags, 0o600)
    try:
        secure_path(lock_path, directory=False, mode=0o600, gid=0)
        info = os.fstat(fd)
        named = os.lstat(lock_path)
        if info.st_nlink != 1 or (info.st_dev, info.st_ino) != (named.st_dev, named.st_ino):
            raise InstallError("unsafe_lock")
        deadline = time.monotonic() + 3
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    raise InstallError("busy")
                time.sleep(0.02)
        yield
    finally:
        os.close(fd)


def creation_arguments():
    # shadow4.13 intentionally discards account expiry for --system/-r.
    # A normal UID is safe with no extra groups/subids and explicit no-aging.
    return ["/usr/sbin/useradd", "--user-group", "--no-create-home", "--no-log-init",
            "--home-dir", HOME.as_posix(), "--shell", STAGED_SHELL, "--expiredate", STAGED_EXPIRY,
            "--password", "!", "--inactive", "-1", "--key", "PASS_MIN_DAYS=-1",
            "--key", "PASS_MAX_DAYS=-1", "--key", "PASS_WARN_AGE=-1",
            "--key", "SUB_UID_COUNT=0", "--key", "SUB_GID_COUNT=0", USER]


def install(client_address, check_only=False):
    import pwd
    preflight(client_address)
    shadow_api()
    try:
        pwd.getpwnam(USER)
    except KeyError:
        if check_only:
            raise InstallError("not_installed")
        if os.path.lexists(HOME):
            raise InstallError("account_conflict")
        if not Path(STAGED_SHELL).is_file():
            raise InstallError("staged_shell_missing")
        run_fixed(creation_arguments())
    entry = account(allow_staged=not check_only)
    preflight(client_address)
    if not check_only:
        ensure_directory(HOME, 0o750, entry.pw_gid)
    with registry_lock(create=not check_only):
        return install_locked(entry, client_address, check_only)


def install_locked(entry, client_address, check_only):
    if check_only:
        for path, mode in ((HOME, 0o750), (HOME / ".ssh", 0o750), (HOME / "slots", 0o750)):
            secure_path(path, directory=True, mode=mode, gid=entry.pw_gid)
        for path, mode, gid in ((KEYS, 0o640, entry.pw_gid), (REGISTRY, 0o600, 0),
                                (RELAY, 0o755, 0), (ADMIN, 0o755, 0), (WRAPPER, 0o755, 0)):
            secure_path(path, directory=False, mode=mode, gid=gid)
        for n in range(2):
            secure_path(HOME / "slots" / str(n), directory=False, mode=0o640, gid=entry.pw_gid)
        state = json.loads(REGISTRY.read_text())
        validate_registry(state)
        if KEYS.read_text() != authorized_lines(state):
            raise InstallError("registry_keys_mismatch")
        verify_empty_secondary(entry.pw_gid)
        return {"state": "installed"}
    ensure_directory(RELAY.parent, 0o755, 0)
    for path in (HOME, HOME / ".ssh", HOME / "slots"):
        ensure_directory(path, 0o750, entry.pw_gid)
    # Never erase/overwrite an existing secondary key file to force compatibility.
    verify_empty_secondary(entry.pw_gid, create=True)
    for n in range(2):
        if not os.path.lexists(HOME / "slots" / str(n)):
            atomic_write(HOME / "slots" / str(n), b"", 0o640, entry.pw_gid)
        secure_path(HOME / "slots" / str(n), directory=False, mode=0o640, gid=entry.pw_gid)
    source = Path(__file__).absolute()
    relay_source = source.with_name("egress-connect.py")
    if source.is_symlink() or relay_source.is_symlink() or not relay_source.is_file():
        raise InstallError("source_invalid")
    atomic_write(RELAY, relay_source.read_bytes(), 0o755, 0)
    atomic_write(ADMIN, source.read_bytes(), 0o755, 0)
    wrapper = f'#!/bin/sh\nexec /usr/bin/python3 -I {ADMIN.as_posix()} --admin "$@"\n'.encode()
    atomic_write(WRAPPER, wrapper, 0o755, 0)
    if not os.path.lexists(REGISTRY):
        atomic_write(REGISTRY, json.dumps(empty_registry()).encode(), 0o600, 0)
    secure_path(REGISTRY, directory=False, mode=0o600, gid=0)
    state = json.loads(REGISTRY.read_text())
    validate_registry(state)
    # Reinstallation never empties existing keys or generation history.
    atomic_write(KEYS, authorized_lines(state).encode(), 0o640, entry.pw_gid)
    verify_empty_secondary(entry.pw_gid)
    preflight(client_address)
    if entry.pw_shell == STAGED_SHELL:
        # Last mutating step: no login shell until policy + files are proven safe.
        promote_staged_account()
    return {"state": "installed", "registered_keys": len(state["keys"])}


def promote_staged_account():
    try:
        run_fixed(["/usr/sbin/usermod", "--expiredate", "", "--shell", "/bin/sh", USER])
        if account().pw_shell != "/bin/sh":
            raise InstallError("promotion_verification_failed")
    except (OSError, ValueError, KeyError, InstallError, subprocess.SubprocessError) as error:
        # Called ONLY for a previously verified disabled staged account.
        # Never apply this rollback to an account active at installer entry.
        try:
            run_fixed(["/usr/sbin/usermod", "--expiredate", STAGED_EXPIRY, "--shell", STAGED_SHELL, USER])
            if account(allow_staged=True).pw_shell != STAGED_SHELL:
                raise InstallError("promotion_containment_failed")
        except (OSError, ValueError, KeyError, InstallError, subprocess.SubprocessError) as containment_error:
            raise InstallError("promotion_containment_failed") from containment_error
        raise InstallError("promotion_failed_contained") from error


def read_request():
    deadline, data = time.monotonic() + 5, bytearray()
    with selectors.DefaultSelector() as selector:
        selector.register(sys.stdin.buffer, selectors.EVENT_READ)
        while True:
            if not selector.select(max(0, deadline - time.monotonic())):
                raise InstallError("request_deadline")
            chunk = os.read(sys.stdin.fileno(), 4096)
            if not chunk:
                break
            data.extend(chunk)
            if len(data) > 8192 or time.monotonic() >= deadline:
                raise InstallError("request_too_large")
    def no_duplicates(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise InstallError("invalid_request")
            result[key] = value
        return result
    return json.loads(data.decode("utf-8"), object_pairs_hook=no_duplicates)


def administer(action, request):
    entry = account()
    secure_path(HOME, directory=True, mode=0o750, gid=entry.pw_gid)
    secure_path(KEYS.parent, directory=True, mode=0o750, gid=entry.pw_gid)
    with registry_lock():
        verify_empty_secondary(entry.pw_gid)
        secure_path(REGISTRY, directory=False, mode=0o600, gid=0)
        if REGISTRY.stat().st_size > 16384:
            raise InstallError("registry_invalid")
        state = json.loads(REGISTRY.read_text())
        updated, result = apply_request(state, action, request)
        # Journal first; retry safely repairs a crash before authorized_keys ack.
        atomic_write(REGISTRY, json.dumps(updated, sort_keys=True).encode(), 0o600, 0)
        atomic_write(KEYS, authorized_lines(updated).encode(), 0o640, entry.pw_gid)
        return result


def main():
    try:
        if os.name != "posix" or os.geteuid() != 0:
            raise InstallError("root_required")
        parser = argparse.ArgumentParser()
        parser.add_argument("--admin", action="store_true")
        parser.add_argument("action", choices=("check", "install", "register", "status", "retire"))
        parser.add_argument("--client-address")
        args = parser.parse_args()
        if args.admin:
            if args.action not in ("register", "status", "retire") or args.client_address:
                raise InstallError("invalid_request")
            result = administer(args.action, read_request())
        else:
            if args.action not in ("check", "install") or not args.client_address:
                raise InstallError("preflight_address_required")
            result = install(args.client_address, args.action == "check")
        print(json.dumps(result, separators=(",", ":")))
        return 0
    except (OSError, ValueError, KeyError, InstallError, subprocess.SubprocessError):
        print('{"state":"failed","code":"EGRESS_ADMIN_UNAVAILABLE"}')
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
