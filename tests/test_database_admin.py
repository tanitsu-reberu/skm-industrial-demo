import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import uuid
from urllib.parse import urlparse
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("dbadmin", Path(__file__).resolve().parents[1] / "scripts/database-admin.py")
admin = importlib.util.module_from_spec(spec)
spec.loader.exec_module(admin)

LEGACY_COUNTERS = {"otp_codes", "admin_sessions", "admin_security_events", "admin_totp_state", "contact_diagnostics"}
TELEGRAM_COUNTERS = {"telegram_capabilities", "telegram_launches", "telegram_mini_sessions", "telegram_updates",
                     "telegram_provision_grants", "telegram_bootstrap", "telegram_auth_challenges", "telegram_outbox", "totp_consumptions"}


def counter_output(telegram=False, count=0):
    names = LEGACY_COUNTERS | TELEGRAM_COUNTERS if telegram else LEGACY_COUNTERS
    rows = [{"policy": "telegram" if telegram else "legacy"}]
    rows.extend({"table": name, "count": count if name == "otp_codes" else 0} for name in sorted(names))
    return "\n".join(json.dumps(row) for row in rows)


class DatabaseAdminTests(unittest.TestCase):
    def test_invalid_modes_rejected_before_connection_in_both_orders(self):
        invalid = [
            ["retention", "--apply", "--dry-run"], ["retention", "--dry-run", "--apply"],
            ["inventory", "--apply"], ["inventory", "--dry-run"],
            ["retention", "--backup", "/fixture.dump"], ["retention", "--source-utc-verified"],
        ]
        for args in invalid:
            with self.subTest(args=args), patch.object(admin, "query") as query, patch("sys.stderr"), \
                    patch("sys.argv", ["database-admin.py", *args, "--expected-database", "closure_570e5006"]):
                with self.assertRaises(SystemExit):
                    admin.main()
                query.assert_not_called()

    def test_fake_magic_archive_rejected_by_actual_pg_restore(self):
        with tempfile.TemporaryDirectory(prefix="skm-backup-test-") as directory:
            backup = Path(directory) / "fake.dump"
            backup.write_bytes(b"PGDMPnot-an-archive")
            checksum = hashlib.sha256(backup.read_bytes()).hexdigest()
            manifest = Path(directory) / "proof.json"
            proof = dict(formatVersion=1, kind="full-database", database="closure_570e5006", checksum=checksum,
                         restoreVerification=dict(status="passed", database="closure_fixture_restored", countsVerified=True, verifiedAt="2026-11-26T00:00:00Z"))
            manifest.write_text(json.dumps(proof), encoding="utf-8")
            backup.chmod(0o600)
            manifest.chmod(0o600)
            # On an isolated Linux runner pg_restore can read the synthetic archive
            # directly. Keep the existing Docker fixture as the default.
            command = ("pg_restore",) if os.environ.get("SKM_TEST_LOCAL_PG_RESTORE") == "1" else (
                "docker", "exec", "-i", os.environ.get("SKM_TEST_PG_CONTAINER", "skm-audit-pg-20261125"), "pg_restore")
            with self.assertRaises(subprocess.CalledProcessError) as rejected:
                admin.retire_sql(str(backup), checksum, str(manifest), "closure_570e5006",
                                 restore_command=command)
            self.assertEqual(rejected.exception.returncode, 1)
            with self.assertRaises(ValueError):
                admin.retire_sql(str(backup), checksum, str(manifest), "wrong_fixture")

    def test_retention_target_guard_precedes_advisory_lock_and_mutations(self):
        sql = admin.retention_sql(True, expected_database="closure_570e5006")
        self.assertLess(sql.index("current_database()"), sql.index("pg_advisory_xact_lock"))
        self.assertLess(sql.index("current_database()"), sql.index("DELETE"))
        with self.assertRaises(ValueError):
            admin.retention_sql(True)

    def test_retention_named_policies_and_malformed_evidence(self):
        for telegram in (False, True):
            valid = counter_output(telegram)
            names = LEGACY_COUNTERS | TELEGRAM_COUNTERS if telegram else LEGACY_COUNTERS
            self.assertEqual(set(admin.retention_counts(valid)), names)
            rows = valid.splitlines()
            invalid = ["\n".join(rows[1:]), "\n".join(rows[:-1]), valid + "\n" + rows[-1],
                       valid + "\n" + rows[0], valid + '\n{"table":"unknown","count":0}',
                       valid + '\n{"table":"otp_codes","count":0,"extra":0}',
                       valid + '\n[]', valid + '\nnot-json',
                       valid.replace('"policy": "telegram"', '"policy": "legacy"') if telegram else
                       valid.replace('"policy": "legacy"', '"policy": "telegram"'),
                       valid + '\n{"table":"otp_codes","count":0,"count":1}']
            for value in (-1, 1001, 1.5, True, None, "0"):
                changed = [json.loads(row) for row in rows]
                changed[1]["count"] = value
                invalid.append("\n".join(json.dumps(row) for row in changed))
            for index, output in enumerate(invalid):
                with self.subTest(telegram=telegram, case=index), self.assertRaises(ValueError):
                    admin.retention_counts(output)

    def test_retention_bounded_drain_and_dry_run_counts(self):
        for telegram in (False, True):
            full = counter_output(telegram, 1000)
            with patch.object(admin, "query", return_value=full) as query:
                result = admin.run_retention("closure_570e5006", apply=True)
                self.assertEqual((result["batches"], result["counts"]["otp_codes"], result["backlogPossible"]), (4, 4000, True))
                self.assertEqual(query.call_count, 4)
            with patch.object(admin, "query", side_effect=[full, counter_output(telegram)]) as query:
                result = admin.run_retention("closure_570e5006", apply=True)
                self.assertEqual((result["batches"], result["counts"]["otp_codes"], result["backlogPossible"]), (2, 1000, False))
                self.assertEqual(query.call_count, 2)
            with patch.object(admin, "query", return_value=full) as query:
                self.assertEqual(admin.run_retention("closure_570e5006")["batches"], 1)
                self.assertEqual(query.call_count, 1)
            with patch.object(admin, "query", return_value=full), patch.object(admin.time, "monotonic", side_effect=[0, 1]):
                self.assertEqual(admin.run_retention("closure_570e5006", True, time_budget=0.1)["batches"], 1)


@unittest.skipUnless(os.environ.get("SKM_RETENTION_TEST_PG"), "isolated PostgreSQL CLI fixture required")
class RetentionCliPostgresTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        target = urlparse(os.environ["SKM_RETENTION_TEST_PG"])
        if target.scheme != "postgresql" or target.hostname != "127.0.0.1" or target.path != "/postgres":
            raise ValueError("loopback disposable PostgreSQL admin fixture required")
        cls.root = Path(__file__).resolve().parents[1]
        cls.env = {**os.environ, "PGHOST": target.hostname, "PGPORT": str(target.port or 5432),
                   "PGUSER": target.username or "postgres", "PGPASSWORD": target.password or "", "PGDATABASE": "postgres"}
        suffix = uuid.uuid4().hex[:16]
        cls.role = "retention_role_" + suffix
        cls.databases = ["retention_legacy_" + suffix, "retention_telegram_" + suffix]
        cls.addClassCleanup(cls.cleanup_fixture)
        baseline = """
CREATE TABLE users(id BIGINT PRIMARY KEY,email TEXT,role TEXT);
CREATE TABLE contact_requests(id BIGSERIAL PRIMARY KEY,name TEXT,phone TEXT,email TEXT,comment TEXT,status TEXT DEFAULT 'new',created_at TIMESTAMPTZ DEFAULT clock_timestamp(),updated_at TIMESTAMPTZ DEFAULT clock_timestamp(),diagnostic_at TIMESTAMPTZ,diagnostic_ip_hash TEXT,diagnostic_agent TEXT);
CREATE TABLE otp_codes(id BIGINT PRIMARY KEY,expires_at TIMESTAMPTZ);
CREATE TABLE admin_sessions(token_hash TEXT PRIMARY KEY,expires_at TIMESTAMPTZ);
CREATE TABLE admin_security_events(id BIGSERIAL PRIMARY KEY,created_at TIMESTAMPTZ DEFAULT clock_timestamp(),event_type TEXT,outcome TEXT,target_id TEXT);
CREATE TABLE admin_totp_state(email TEXT PRIMARY KEY,attempt_window BIGINT);
"""
        for index, database in enumerate(cls.databases):
            cls.sql("CREATE DATABASE " + database, "postgres")
            cls.sql(baseline, database)
            if index:
                cls.sql((cls.root / "migrations/004-telegram-console.sql").read_text(encoding="utf-8"), database)
            grants = (cls.root / "deploy/skm-site-maintenance-grants.sql").read_text(encoding="utf-8")
            cls.sql(grants.replace("skm_site_maintenance", cls.role).replace("DATABASE skm_site TO", "DATABASE " + database + " TO"), database)
            if index:
                # The exact optional maintenance bridge from the installed additive grant file.
                grants = (cls.root / "deploy/skm-site-telegram-mail-grants.sql").read_text(encoding="utf-8")
                cls.sql(grants[grants.rindex("DO $$ BEGIN"):].replace("skm_site_maintenance", cls.role), database)
        cls.sql("ALTER ROLE " + cls.role + " PASSWORD 'synthetic-retention-only'", "postgres")

    @classmethod
    def sql(cls, statement, database):
        return subprocess.run(["psql", "-X", "--no-password", "-qAt", "-v", "ON_ERROR_STOP=1"], input=statement,
                              env={**cls.env, "PGDATABASE": database}, text=True, encoding="utf-8",
                              capture_output=True, check=True, timeout=30).stdout.strip()

    @classmethod
    def cleanup_fixture(cls):
        for database in cls.databases:
            cls.sql("DROP DATABASE IF EXISTS " + database + " WITH (FORCE)", "postgres")
        cls.sql("DROP ROLE IF EXISTS " + cls.role, "postgres")

    def test_real_cli_legacy_and_telegram_restricted_role(self):
        for index, database in enumerate(self.databases):
            with self.subTest(telegram=bool(index)):
                self.sql("INSERT INTO otp_codes SELECT n,clock_timestamp()-interval '2 days' FROM generate_series(1,2001) n", database)
                if index:
                    self.sql("INSERT INTO totp_consumptions(subject,key_generation,purpose,step,created_at) SELECT 'synthetic','generation','web',n,clock_timestamp()-interval '5 days' FROM generate_series(1,1001) n", database)
                def cli(mode):
                    result = subprocess.run([sys.executable, str(self.root / "scripts/database-admin.py"), "retention", mode,
                                             "--expected-database", database], env={**self.env, "PGDATABASE": database,
                                             "PGUSER": self.role, "PGPASSWORD": "synthetic-retention-only"},
                                            capture_output=True, text=True, encoding="utf-8", timeout=60)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    return json.loads(result.stdout)
                dry = cli("--dry-run")
                names = LEGACY_COUNTERS | TELEGRAM_COUNTERS if index else LEGACY_COUNTERS
                self.assertEqual(set(dry["counts"]), names)
                self.assertEqual((dry["batches"], dry["counts"]["otp_codes"], dry["backlogPossible"]), (1, 1000, True))
                self.assertEqual(self.sql("SELECT count(*) FROM otp_codes", database), "2001")
                applied = cli("--apply")
                self.assertEqual((applied["batches"], applied["counts"]["otp_codes"], applied["backlogPossible"]), (3, 2001, False))
                self.assertEqual(self.sql("SELECT count(*) FROM otp_codes", database), "0")
                if index:
                    self.assertEqual(applied["counts"]["totp_consumptions"], 1001)
                    self.assertEqual(self.sql("SELECT count(*) FROM totp_consumptions", database), "0")
                    self.assertEqual(self.sql("SELECT has_table_privilege('" + self.role + "','telegram_config','SELECT')", database), "f")
                self.sql("INSERT INTO otp_codes SELECT n,clock_timestamp()-interval '2 days' FROM generate_series(1,5001) n", database)
                bounded = cli("--apply")
                self.assertEqual((bounded["batches"], bounded["counts"]["otp_codes"], bounded["backlogPossible"]), (4, 4000, True))
                self.assertEqual(self.sql("SELECT count(*) FROM otp_codes", database), "1001")


if __name__ == "__main__":
    unittest.main()
