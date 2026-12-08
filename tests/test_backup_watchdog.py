"""Synthetic failures only: never stops or changes a working backup timer."""
import importlib.util
from pathlib import Path
import subprocess
from types import SimpleNamespace
import unittest
from unittest.mock import patch

path=Path(__file__).resolve().parents[1]/'deploy/backup/watchdog.py'
spec=importlib.util.spec_from_file_location('watchdog',path)
watchdog=importlib.util.module_from_spec(spec);spec.loader.exec_module(watchdog)

class WatchdogTests(unittest.TestCase):
    def test_transient_handshake_retries_before_alerting(self):
        with patch.object(watchdog.subprocess,'run',side_effect=[subprocess.TimeoutExpired('ssh',12),SimpleNamespace(stdout='1000')]) as run,patch.object(watchdog.time,'sleep'):
            self.assertTrue(watchdog.probe(1010));self.assertEqual(run.call_count,2)

    def test_persistent_transport_failure_is_bounded(self):
        with patch.object(watchdog.subprocess,'run',side_effect=subprocess.TimeoutExpired('ssh',12)) as run,patch.object(watchdog.time,'sleep'):
            self.assertFalse(watchdog.probe(1000));self.assertEqual(run.call_count,3)

    def test_stale_and_malformed_stamps_are_not_retried_or_accepted(self):
        for value in ['1','not a timestamp','9999999']:
            with patch.object(watchdog.subprocess,'run',return_value=SimpleNamespace(stdout=value)) as run:
                self.assertFalse(watchdog.probe(10000));self.assertEqual(run.call_count,1)

    def test_sustained_failure_and_stable_recovery_each_send_once(self):
        events=[];state={}
        for now,ok in [(1000,False),(1060,False),(1120,False),(1180,False),(1240,True),(1300,False),(1360,True),(1420,True),(1480,True)]:
            state=watchdog.advance(state,ok,now,events.append)
        self.assertEqual(events,[True,False]);self.assertFalse(state['down'])

    def test_failed_notification_does_not_commit_a_recovery(self):
        original={'since':1000,'down':True,'healthy':1}
        def fail(_):raise OSError('synthetic SMTP unavailable')
        with self.assertRaises(OSError):watchdog.advance(original,True,1500,fail)
        self.assertTrue(original['down']);self.assertEqual(original['healthy'],1)

if __name__=='__main__':unittest.main()
