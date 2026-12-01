import base64
import importlib.util
import json
import multiprocessing
import os
from pathlib import Path
import stat
import struct
import subprocess
import sys
import tempfile
from contextlib import ExitStack, contextmanager
from types import SimpleNamespace
import unittest
from unittest import mock
import uuid

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("skm_egress_install", Path(__file__).parents[1] / "scripts/telegram/install-egress.py")
install = importlib.util.module_from_spec(spec)
spec.loader.exec_module(install)


def key(seed):
    raw = struct.pack(">I", 11) + b"ssh-ed25519" + struct.pack(">I", 32) + bytes([seed]) * 32
    return "ssh-ed25519 " + base64.b64encode(raw).decode()


class InstallerTests(unittest.TestCase):
    def setUp(self):
        self.installation = str(uuid.uuid4())

    def request(self, generation="1", seed=1):
        return {"installation_id": self.installation, "generation": generation,
                "public_key": key(seed), "receipt_id": str(uuid.uuid4())}

    def test_monotonic_registration_idempotency_capacity_and_retired_replay(self):
        state, response = install.apply_request(install.empty_registry(), "register", self.request())
        self.assertEqual(response["state"], "registered")
        self.assertEqual(install.apply_request(state, "register", self.request())[0], state)
        state, _ = install.apply_request(state, "register", self.request("2", 2))
        with self.assertRaises(install.InstallError):
            install.apply_request(state, "register", self.request("3", 3))
        with self.assertRaises(install.InstallError):
            install.apply_request(state, "register", self.request("1", 1))
        state, _ = install.apply_request(state, "retire", {"installation_id": self.installation, "generation": "1"})
        state, _ = install.apply_request(state, "retire", {"installation_id": self.installation, "generation": "2"})
        self.assertEqual(state["max_generation"], "2")
        with self.assertRaises(install.InstallError):
            install.apply_request(state, "register", self.request("2", 2))
        state, _ = install.apply_request(state, "register", self.request("3", 3))
        self.assertEqual(state["max_generation"], "3")

    def test_options_newlines_other_accounts_and_oversized_keys_are_rejected(self):
        for value in (key(1) + "\n" + key(2), 'command="sh" ' + key(1), key(1) + " arbitrary", "x" * 8192):
            with self.assertRaises(install.InstallError):
                install.apply_request(install.empty_registry(), "register", {**self.request(), "public_key": value})
        for gen in ("0", "-1", "01", "9223372036854775808", 1):
            with self.assertRaises(install.InstallError):
                install.apply_request(install.empty_registry(), "register", self.request(gen))
        state, _ = install.apply_request(install.empty_registry(), "register", self.request())
        with self.assertRaises(install.InstallError):
            install.apply_request(state, "register", {**self.request("2", 2), "installation_id": str(uuid.uuid4())})
        with self.assertRaises(install.InstallError):
            install.apply_request(state, "register", {**self.request("2", 2), "target": "localhost"})

    def test_authorized_keys_restrictions_are_generated_not_accepted(self):
        state, _ = install.apply_request(install.empty_registry(), "register", self.request())
        line = install.authorized_lines(state)
        self.assertEqual(line, 'restrict,command="/usr/bin/python3 -I /usr/local/libexec/skm-tg-egress-relay.py" ' + key(1) + ' skm-telegram-egress\n')
        self.assertNotIn("permitopen", line)
        self.assertNotIn("receipt", line)

    def test_policy_gate_never_weakens_global_policy(self):
        good = "pubkeyauthentication yes\nstrictmodes yes\nusepam yes\nauthorizedkeysfile .ssh/authorized_keys\nauthenticationmethods any\nforcecommand none\nchrootdirectory none\n"
        install.policy_compatible(good)
        for text in (good.replace("usepam yes", "usepam no"), good.replace("strictmodes yes", "strictmodes no"),
                     good + "allowusers deploy\n", good.replace("authenticationmethods any", "authenticationmethods publickey,password"),
                     good.replace("forcecommand none", "forcecommand internal-sftp"),
                     good + "authorizedkeyscommand /bin/provider\n", good + "trustedusercakeys /etc/ca.pub\n",
                     good + "authorizedprincipalscommand /bin/provider\n", good + "authorizedprincipalsfile .ssh/principals\n",
                     good + "hostbasedauthentication yes\n", good + "gssapiauthentication yes\n",
                     good + "passwordauthentication yes\n", good + "kbdinteractiveauthentication yes\n",
                     good + "permituserenvironment yes\n",
                     good.replace("authorizedkeysfile .ssh/authorized_keys", "authorizedkeysfile .ssh/authorized_keys /tmp/keys")):
            with self.assertRaises(install.InstallError):
                install.policy_compatible(text)
        with mock.patch.object(install, "run_fixed") as run:
            with self.assertRaises(install.InstallError):
                install.preflight("127.0.0.1")
            run.assert_not_called()
        # Actual NL default is allowed ONLY with the separate mandatory filesystem proof.
        install.policy_compatible(good.replace("authorizedkeysfile .ssh/authorized_keys", "authorizedkeysfile .ssh/authorized_keys .ssh/authorized_keys2"))

    def test_registry_corruption_and_conflicting_public_material_fail(self):
        state, _ = install.apply_request(install.empty_registry(), "register", self.request())
        with self.assertRaises(install.InstallError):
            install.apply_request(state, "register", self.request("1", 2))
        damaged = json.loads(json.dumps(state))
        damaged["keys"][0]["fingerprint"] = "SHA256:wrong"
        with self.assertRaises(install.InstallError):
            install.authorized_lines(damaged)

    @unittest.skipUnless(os.name == "posix" and hasattr(os, "geteuid") and os.geteuid() == 0, "Linux root filesystem enforcement")
    def test_atomic_public_files_permissions_symlinks_and_ancestors(self):
        with tempfile.TemporaryDirectory(prefix="skm-install-test-", dir=str(Path.home())) as directory:
            parent = Path(directory)
            os.chmod(parent, 0o750)
            target = parent / "keys"
            install.atomic_write(target, b"public-only", 0o640, 0)
            self.assertEqual(target.read_bytes(), b"public-only")
            self.assertEqual(stat.S_IMODE(target.stat().st_mode), 0o640)
            install.atomic_write(target, b"updated", 0o640, 0)
            self.assertEqual(target.read_bytes(), b"updated")
            link = parent / "link"
            link.symlink_to(target)
            with self.assertRaises(install.InstallError):
                install.atomic_write(link, b"attack", 0o640, 0)
            os.chmod(target, 0o666)
            with self.assertRaises(install.InstallError):
                install.atomic_write(target, b"attack", 0o640, 0)
            os.chmod(target, 0o640)
            os.chmod(parent, 0o777)
            with self.assertRaises(install.InstallError):
                install.secure_path(target)

    @contextmanager
    def sandbox(self, staged=False):
        """All root operations restricted to a private disposable directory."""
        with tempfile.TemporaryDirectory(prefix="skm-egress-regression-", dir=str(Path.home())) as directory:
            base = Path(directory)
            os.chmod(base, 0o750)
            (base / "sbin").mkdir(mode=0o755)
            entry = SimpleNamespace(pw_gid=0, pw_shell=install.STAGED_SHELL if staged else "/bin/sh")
            with ExitStack() as stack:
                for name, value in {"HOME": base / "home", "KEYS": base / "home/.ssh/authorized_keys",
                                    "REGISTRY": base / "home/registry.json", "RELAY": base / "libexec/relay.py",
                                    "ADMIN": base / "libexec/admin.py", "WRAPPER": base / "sbin/admin"}.items():
                    stack.enter_context(mock.patch.object(install, name, value))
                stack.enter_context(mock.patch.object(install, "account", return_value=entry))
                stack.enter_context(mock.patch.object(install, "preflight"))
                stack.enter_context(mock.patch("pwd.getpwnam", return_value=entry))
                yield entry

    @unittest.skipUnless(os.name == "posix" and hasattr(os, "geteuid") and os.geteuid() == 0, "Linux root concurrency/installer test")
    def test_reinstall_serializes_with_register_retire_and_cannot_resurrect(self):
        ctx = multiprocessing.get_context("fork")
        with self.sandbox():
            install.install("8.8.8.8")
            first = self.request()
            second = self.request("2", 2)
            install.administer("register", first)
            read_old, allow_publish, rotated = ctx.Event(), ctx.Event(), ctx.Event()
            failures = ctx.Queue()

            def reinstall():
                original = install.authorized_lines

                def pause_after_read(state):
                    read_old.set()
                    if not allow_publish.wait(2):
                        raise RuntimeError("test barrier deadline")
                    return original(state)

                try:
                    with mock.patch.object(install, "authorized_lines", side_effect=pause_after_read):
                        install.install("8.8.8.8")
                except Exception as error:
                    failures.put(type(error).__name__)

            def rotate():
                try:
                    install.administer("register", second)
                    install.administer("retire", {"installation_id": self.installation, "generation": "1"})
                    rotated.set()
                except Exception as error:
                    failures.put(type(error).__name__)

            installer = ctx.Process(target=reinstall)
            rotation = ctx.Process(target=rotate)
            installer.start()
            try:
                self.assertTrue(read_old.wait(2))
                rotation.start()
                self.assertFalse(rotated.wait(0.15), "rotation must wait for the installer's same lock")
            finally:
                allow_publish.set()
                installer.join(4)
                if rotation.pid is not None:
                    rotation.join(4)
                for process in (installer, rotation):
                    if process.pid is not None and process.is_alive():
                        process.terminate()
                        process.join(2)
            self.assertEqual(installer.exitcode, 0)
            self.assertEqual(rotation.exitcode, 0)
            self.assertTrue(rotated.is_set())
            self.assertTrue(failures.empty())
            state = json.loads(install.REGISTRY.read_text())
            self.assertEqual([k["generation"] for k in state["keys"]], ["2"])
            self.assertEqual(install.KEYS.read_text(), install.authorized_lines(state))
            self.assertNotIn(first["public_key"], install.KEYS.read_text())

    @unittest.skipUnless(os.name == "posix" and hasattr(os, "geteuid") and os.geteuid() == 0, "Linux managed secondary proof")
    def test_secondary_empty_file_proof_and_helper_cannot_overwrite_nonempty(self):
        with self.sandbox():
            install.install("8.8.8.8")
            secondary = install.KEYS.parent / "authorized_keys2"
            self.assertEqual(secondary.read_bytes(), b"")
            self.assertEqual(stat.S_IMODE(secondary.stat().st_mode), 0o640)
            install.verify_empty_secondary(0)
            secondary.write_text(key(9))
            for operation in (lambda: install.install("8.8.8.8"), lambda: install.install("8.8.8.8", check_only=True),
                              lambda: install.administer("register", self.request())):
                with self.assertRaises(install.InstallError):
                    operation()
            self.assertEqual(secondary.read_text(), key(9))
            secondary.unlink()
            secondary.symlink_to(install.KEYS)
            with self.assertRaises(install.InstallError):
                install.verify_empty_secondary(0)
            secondary.unlink()
            secondary.touch(mode=0o640)
            alias = secondary.with_name("hardlink")
            os.link(secondary, alias)
            with self.assertRaises(install.InstallError):
                install.verify_empty_secondary(0)

    @unittest.skipUnless(os.name == "posix" and hasattr(os, "geteuid") and os.geteuid() == 0, "Linux staged account proof")
    def test_staged_shell_only_activated_after_proof_and_failure_never_activates(self):
        with self.sandbox(staged=True) as entry:
            def promote(args):
                entry.pw_shell = args[args.index("--shell") + 1]
                return ""
            with mock.patch.object(install, "run_fixed", side_effect=promote) as run:
                install.install("8.8.8.8")
                run.assert_called_once_with(["/usr/sbin/usermod", "--expiredate", "", "--shell", "/bin/sh", install.USER])
            entry.pw_shell = install.STAGED_SHELL
            with mock.patch.object(install, "run_fixed", return_value="") as run:
                (install.KEYS.parent / "authorized_keys2").write_text(key(9))
                with self.assertRaises(install.InstallError):
                    install.install("8.8.8.8")
                run.assert_not_called()
        # Unsupported effective policy fails before looking up/creating the account.
        with mock.patch.object(install, "preflight", side_effect=install.InstallError("alternative_key_authority")), \
                mock.patch("pwd.getpwnam") as lookup, mock.patch.object(install, "run_fixed") as run:
            with self.assertRaises(install.InstallError):
                install.install("8.8.8.8")
            lookup.assert_not_called()
            run.assert_not_called()

    @unittest.skipUnless(os.name == "posix" and hasattr(os, "geteuid") and os.geteuid() == 0, "Linux new-account ordering proof")
    def test_new_account_is_created_nologin_and_postcreate_failure_keeps_it_staged(self):
        with self.sandbox(staged=True) as entry, mock.patch("pwd.getpwnam", side_effect=KeyError):
            def update(args):
                entry.pw_shell = args[args.index("--shell") + 1]
                return ""
            with mock.patch.object(install, "run_fixed", side_effect=update) as run:
                install.install("8.8.8.8")
                calls = [call.args[0] for call in run.call_args_list]
                self.assertEqual(len(calls), 2)
                self.assertEqual(calls[0], install.creation_arguments())
                self.assertNotIn("--system", calls[0])
                self.assertEqual(calls[1], ["/usr/sbin/usermod", "--expiredate", "", "--shell", "/bin/sh", install.USER])
        with self.sandbox(staged=True), mock.patch("pwd.getpwnam", side_effect=KeyError), \
                mock.patch.object(install, "run_fixed", return_value="") as run, \
                mock.patch.object(install, "verify_empty_secondary", side_effect=install.InstallError("unsafe_secondary")):
            with self.assertRaises(install.InstallError):
                install.install("8.8.8.8")
            self.assertEqual(len(run.call_args_list), 1)
            self.assertIn("/usr/sbin/nologin", run.call_args.args[0])
            self.assertIn("1", run.call_args.args[0])

    @unittest.skipUnless(os.name == "posix", "Dedicated Linux account metadata checks")
    def test_expiry_verified_for_staged_and_active_accounts_without_shadow_export(self):
        entry = SimpleNamespace(pw_uid=999, pw_gid=999, pw_dir=str(install.HOME), pw_shell=install.STAGED_SHELL)
        with mock.patch("pwd.getpwnam", return_value=entry), mock.patch.object(os, "getgrouplist", return_value=[999]), \
                mock.patch.object(install, "run_fixed", return_value=install.USER + " L metadata"), \
                mock.patch.object(install, "account_expiry", return_value=1) as expiry, \
                mock.patch.object(install, "password_aging_disabled", return_value=True) as aging:
            self.assertIs(install.account(allow_staged=True), entry)
            with self.assertRaises(install.InstallError):
                install.account()
            expiry.return_value = -1
            with self.assertRaisesRegex(install.InstallError, "staged_account_not_disabled"):
                install.account(allow_staged=True)
            entry.pw_shell = "/bin/sh"
            self.assertIs(install.account(), entry)
            expiry.return_value = 1
            with self.assertRaisesRegex(install.InstallError, "active_account_expiry_conflict"):
                install.account()
            expiry.return_value = -1
            aging.return_value = False
            with self.assertRaisesRegex(install.InstallError, "account_password_aging_conflict"):
                install.account()

    @unittest.skipUnless(os.name == "posix" and hasattr(os, "geteuid") and os.geteuid() == 0, "Staged promotion rollback")
    def test_partial_promotion_is_recontained_but_active_account_never_disabled(self):
        with self.sandbox(staged=True) as entry:
            def partial_promotion(args):
                entry.pw_shell = args[args.index("--shell") + 1]
                if args[args.index("--expiredate") + 1] == "":
                    raise install.InstallError("synthetic_partial_promotion")
                return ""
            with mock.patch.object(install, "run_fixed", side_effect=partial_promotion) as run:
                with self.assertRaisesRegex(install.InstallError, "promotion_failed_contained"):
                    install.promote_staged_account()
                self.assertEqual(entry.pw_shell, install.STAGED_SHELL)
                self.assertEqual(run.call_args_list[-1].args[0], ["/usr/sbin/usermod", "--expiredate", "1",
                                                                 "--shell", "/usr/sbin/nologin", install.USER])
            entry.pw_shell = "/bin/sh"
            with mock.patch.object(install, "preflight", side_effect=install.InstallError("unsupported")), \
                    mock.patch.object(install, "run_fixed") as run:
                with self.assertRaises(install.InstallError):
                    install.install("8.8.8.8")
                run.assert_not_called()
                self.assertEqual(entry.pw_shell, "/bin/sh")

    @unittest.skipUnless(os.name == "posix", "New-account post-policy disable proof")
    def test_rejected_postcreate_policy_sees_expired_nologin_not_ssh_enabled(self):
        entry = SimpleNamespace(pw_shell=install.STAGED_SHELL)
        with mock.patch("pwd.getpwnam", side_effect=KeyError), mock.patch.object(install, "account", return_value=entry), \
                mock.patch.object(install, "run_fixed", return_value="") as run, \
                mock.patch.object(install, "shadow_api"), mock.patch.object(install, "preflight", side_effect=[None, install.InstallError("postcreate_policy")]):
            with self.assertRaises(install.InstallError):
                install.install("8.8.8.8")
            self.assertEqual(len(run.call_args_list), 1)
            args = run.call_args.args[0]
            self.assertEqual(args[args.index("--shell") + 1], install.STAGED_SHELL)
            self.assertEqual(args[args.index("--expiredate") + 1], "1")

    @unittest.skipUnless(os.name == "posix" and hasattr(os, "geteuid") and os.geteuid() == 0
                         and Path("/usr/sbin/useradd").is_file(), "Actual useradd against synthetic prefix databases")
    def test_actual_useradd_creates_expired_noaging_profile_atomically(self):
        # REAL binary, no mock: production arguments, isolated synthetic DB prefix.
        # No real OS account is created or existing shadow entry queried.
        with tempfile.TemporaryDirectory(prefix="skm-useradd-native-", dir=str(Path.home())) as directory:
            root = Path(directory)
            etc = root / "etc"
            (etc / "default").mkdir(parents=True)
            (etc / "passwd").write_text("root:x:0:0:fixture:/root:/bin/sh\n")
            (etc / "shadow").write_text("root:!:1:0:99999:7:::\n")
            (etc / "group").write_text("root:x:0:\n")
            (etc / "gshadow").write_text("root:!::\n")
            (etc / "subuid").write_text("")
            (etc / "subgid").write_text("")
            (etc / "login.defs").write_text("UID_MIN 1000\nUID_MAX 60000\nGID_MIN 1000\nGID_MAX 60000\n"
                                           "PASS_MAX_DAYS 99999\nPASS_MIN_DAYS 0\nPASS_WARN_AGE 7\n"
                                           "SUB_UID_COUNT 65536\nSUB_GID_COUNT 65536\n")
            (etc / "default/useradd").write_text("GROUP=0\nHOME=/home\nINACTIVE=-1\nEXPIRE=\n"
                                                "SHELL=/bin/sh\nCREATE_MAIL_SPOOL=no\n")
            os.chmod(etc / "shadow", 0o600)
            os.chmod(etc / "gshadow", 0o600)
            args = install.creation_arguments()
            result = subprocess.run([args[0], "--prefix", str(root), *args[1:]], stdin=subprocess.DEVNULL,
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10,
                                    env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL": "C", "TZ": "UTC"}, check=False)
            self.assertEqual(result.returncode, 0, "native fixture useradd failed")
            own = next(line.split(":") for line in (etc / "shadow").read_text().splitlines() if line.startswith(install.USER + ":"))
            # Never include the password/hash field in assertions or output.
            self.assertEqual(int(own[7]), 1)
            self.assertTrue(all(value in ("", "-1") for value in own[3:7]))
            password = next(line.split(":") for line in (etc / "passwd").read_text().splitlines() if line.startswith(install.USER + ":"))
            self.assertGreaterEqual(int(password[2]), 1000)
            self.assertEqual(password[6], "/usr/sbin/nologin")
            self.assertEqual((etc / "subuid").read_bytes(), b"")
            self.assertEqual((etc / "subgid").read_bytes(), b"")
            self.assertFalse((root / "var/lib/skm-tg-egress").exists())
            uid_before = password[2]
            promoted = subprocess.run(["/usr/sbin/usermod", "--prefix", str(root), "--expiredate", "",
                                       "--shell", "/bin/sh", install.USER], stdin=subprocess.DEVNULL,
                                      stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10,
                                      env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL": "C", "TZ": "UTC"}, check=False)
            self.assertEqual(promoted.returncode, 0, "native fixture promotion failed")
            own_active = next(line.split(":") for line in (etc / "shadow").read_text().splitlines() if line.startswith(install.USER + ":"))
            passwd_active = next(line.split(":") for line in (etc / "passwd").read_text().splitlines() if line.startswith(install.USER + ":"))
            self.assertIn(own_active[7], ("", "-1"))
            self.assertTrue(all(value in ("", "-1") for value in own_active[3:7]))
            self.assertEqual(passwd_active[2], uid_before)
            self.assertEqual(passwd_active[6], "/bin/sh")

    @unittest.skipUnless(os.name == "posix" and hasattr(os, "geteuid") and os.geteuid() == 0, "Contained staged-account resume")
    def test_existing_contained_staged_uid_is_resumed_not_recreated(self):
        with self.sandbox(staged=True) as entry:
            entry.pw_uid = 994
            def promote(args):
                self.assertEqual(args[0], "/usr/sbin/usermod")
                entry.pw_shell = args[args.index("--shell") + 1]
                return ""
            with mock.patch.object(install, "run_fixed", side_effect=promote) as run:
                install.install("8.8.8.8")
            self.assertEqual(entry.pw_uid, 994)
            self.assertEqual(len(run.call_args_list), 1)
            self.assertEqual(entry.pw_shell, "/bin/sh")


if __name__ == "__main__":
    unittest.main()
