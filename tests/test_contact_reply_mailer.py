"""Synthetic SMTP protocol objects; actual MIME and uncertainty classification, no sockets."""
import importlib.util
import sys
from pathlib import Path
from datetime import datetime, timezone
import smtplib
import unittest
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
spec = importlib.util.spec_from_file_location('new_reply', ROOT / 'scripts/contact-reply-mailer.py')
reply = importlib.util.module_from_spec(spec); spec.loader.exec_module(reply)
from telegram_mail_common import reply_bytes, parse_message, MAILBOX

def job():
    return {'id':'11111111-1111-4111-8111-111111111111','recipient':'client@fixture.invalid','body':'Синтетический ответ',
            'message_id':'<skm-reply-11111111-1111-4111-8111-111111111111@service-skm.ru>',
            'parent_message_id':'<skm-contact-8@service-skm.ru>','reference_ids':[],
            'created_at':datetime(2026,12,1,12,0,tzinfo=timezone.utc)}

class FakeSmtp:
    data_error = False
    exit_error = False
    last = None
    def __init__(self,*args,**kwargs): self.sent=None; FakeSmtp.last=self
    def __enter__(self): return self
    def __exit__(self,*args):
        if self.exit_error: raise smtplib.SMTPServerDisconnected('synthetic QUIT loss')
    def login(self,*args): pass
    def mail(self,sender): self.sender=sender; return 250,b'OK'
    def rcpt(self,recipient): self.recipient=recipient; return 250,b'OK'
    def data(self,raw):
        self.sent=raw
        if self.data_error: raise smtplib.SMTPServerDisconnected('synthetic DATA loss')
        return 250,b'accepted'

class ReplyTests(unittest.TestCase):
    def setUp(self): FakeSmtp.data_error=False; FakeSmtp.exit_error=False
    def test_valid_maximum_unicode_body_has_bounded_complete_mime_payload(self):
        item = job(); item['body'] = '😀' * 12000
        raw = reply_bytes(item)
        self.assertGreater(len(raw), 65536)
        self.assertLessEqual(len(raw), 131072)
        self.assertEqual(parse_message(raw).get_content().strip(), item['body'])

    def test_company_headers_date_thread_and_fixed_confirmed_payload(self):
        item=job(); raw=reply_bytes(item); item['rfc_bytes']=raw
        item['body']='must not regenerate changed fields after dispatch admission'
        self.assertEqual(reply.submit(item,'synthetic-password',FakeSmtp),('smtp_confirmed',None))
        self.assertEqual(FakeSmtp.last.sent,raw)
        message=parse_message(raw)
        self.assertEqual(message['From'],MAILBOX); self.assertEqual(message['Reply-To'],MAILBOX)
        self.assertEqual(str(message['To']),'client@fixture.invalid'); self.assertEqual(str(message['In-Reply-To']),'<skm-contact-8@service-skm.ru>')
        self.assertIn('01 Dec 2026 12:00:00',str(message['Date']))
    def test_data_uncertainty_is_not_retry_and_quit_loss_cannot_undo_acceptance(self):
        FakeSmtp.data_error=True
        self.assertEqual(reply.submit(job(),'synthetic-password',FakeSmtp),('uncertain','DATA_UNCERTAIN'))
        FakeSmtp.data_error=False; FakeSmtp.exit_error=True
        self.assertEqual(reply.submit(job(),'synthetic-password',FakeSmtp),('smtp_confirmed',None))
    def test_explicit_transient_mail_rcpt_data_rejections_retry_without_uncertainty(self):
        for stage in ('mail', 'rcpt', 'data'):
            with self.subTest(stage=stage):
                temporary = type('Temporary', (FakeSmtp,), {stage: lambda self, *args: (451, b'synthetic temporary rejection')})
                self.assertEqual(reply.submit(job(), 'synthetic-password', temporary)[0], 'retry_wait')

    def test_preconnect_failure_known_retry_and_header_injection_rejected(self):
        def unavailable(*args,**kwargs): raise OSError('synthetic connection failure')
        self.assertEqual(reply.submit(job(),'synthetic-password',unavailable),('retry_wait','CONNECT_FAILED'))
        item=job(); item['recipient']='client@fixture.invalid\r\nBcc: other@fixture.invalid'
        self.assertEqual(reply.submit(item,'synthetic-password',FakeSmtp),('failed','CONFIGURATION'))

if __name__=='__main__': unittest.main()
