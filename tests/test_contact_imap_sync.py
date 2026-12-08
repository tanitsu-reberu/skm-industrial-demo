"""Actual parsing, header bounds and archival path with synthetic IMAP/transaction boundaries."""
import importlib.util
import sys
from pathlib import Path
from contextlib import nullcontext
import time
import unittest
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'scripts'))
spec=importlib.util.spec_from_file_location('new_imap',ROOT/'scripts/contact-imap-sync.py')
imap=importlib.util.module_from_spec(spec);spec.loader.exec_module(imap)
from telegram_mail_common import parse_message,reply_bytes
from test_contact_reply_mailer import job

class DiagnosticTests(unittest.TestCase):
    def test_disconnect_reconnects_once_with_the_same_time_budget(self):
        class Remote:
            sock=None
            def __init__(self):self.sock=self
            def __enter__(self):return self
            def __exit__(self,*args):return False
            def settimeout(self,*args):pass
            def login(self,*args):pass
        with patch.dict(imap.os.environ,{'SKM_TELEGRAM_MAIL_ENABLED':'true'}),patch.object(imap.imaplib,'IMAP4_SSL',side_effect=lambda *a,**k:Remote()) as connect,patch.object(imap,'credential',return_value='synthetic'),patch.object(imap,'database',return_value=nullcontext(Connection())),patch.object(imap,'run',side_effect=[imap.imaplib.IMAP4.abort('synthetic EOF'),0]) as run,patch.object(imap.time,'sleep'):
            self.assertEqual(imap.main(),0)
            self.assertEqual(connect.call_count,2)
            self.assertEqual(run.call_args_list[0].args[2],run.call_args_list[1].args[2])

    def test_failed_folder_releases_only_its_claim_without_advancing_cursor(self):
        connection=Connection()
        class Remote:
            def select(self,*args,**kwargs):return 'OK',[]
            def response(self,name):return name,[b'4' if name=='UIDVALIDITY' else b'3']
            def uid(self,*args):raise imap.imaplib.IMAP4.abort('synthetic EOF')
        with self.assertRaises(imap.imaplib.IMAP4.abort):
            imap.sync_folder(connection,Remote(),'INBOX',False,time.monotonic()+10)
        updates=[(sql,args) for sql,args in connection.calls if 'SET lease_until=NULL' in sql]
        self.assertEqual(len(updates),1)
        self.assertIn('claim_id=%s',updates[0][0])
        self.assertFalse(any('SET live_uid=' in sql for sql,args in connection.calls))

    def test_diagnostics_classify_without_logging_exception_contents(self):
        self.assertEqual(imap.failure_code(TimeoutError('secret')), 'NETWORK_TIMEOUT')
        self.assertEqual(imap.failure_code(imap.imaplib.IMAP4.abort('private response')), 'IMAP_DISCONNECTED')
        self.assertEqual(imap.failure_code(imap.SafeFailure('FETCH_FAILED')), 'FETCH_FAILED')
        self.assertEqual(imap.failure_code(imap.SafeFailure('password=secret')), 'INTERNAL_ERROR')
        error=Exception('SQL with private values');error.sqlstate='08006'
        self.assertEqual(imap.failure_code(error),'DATABASE_08006')

class Result:
    def __init__(self,rows=()):self.rows=list(rows)
    def fetchall(self):return self.rows
    def fetchone(self):return self.rows[0] if self.rows else None
class Connection:
    def __init__(self,item=None):self.item=item;self.calls=[];self.archived=None
    def transaction(self):return nullcontext()
    def execute(self,sql,args=()):
        self.calls.append((sql,args))
        if 'WITH chosen AS' in sql:return Result([{'job_id':self.item['id']}])
        if 'SELECT id,body,rfc_bytes' in sql:return Result([self.item])
        if 'SELECT 1 FROM mailbox_observations' in sql:return Result()
        if 'RETURNING *' in sql and 'mailbox_sync_state' in sql:return Result([{'live_uid':0,'backfill_uid':0,'backfill_high':0,'overlap_uid':0,'uidvalidity':4}])
        if 'SELECT 1 FROM mailbox_sync_state' in sql:return Result([{'value':1}])
        return Result()
class ImapTests(unittest.TestCase):
    def test_html_only_reply_excludes_active_markup_and_quoted_original(self):
        raw = ('Content-Type: text/html; charset=utf-8\r\nAuto-Submitted: no\r\n\r\n'
               '<html><head><style>hidden</style></head><body><div>Ответ принят &amp; проверен</div>'
               '<script>danger()</script><blockquote>Старое письмо</blockquote>'
               '<div class="gmail_quote">Другой старый текст</div></body></html>').encode()
        self.assertEqual(imap.human_body(parse_message(raw)), 'Ответ принят & проверен')

    def test_html_reply_plain_preference_attachment_and_system_guards(self):
        from email.message import EmailMessage
        message = EmailMessage()
        message.set_content('Обычный ответ')
        message.add_alternative('<p>HTML ответ</p>', subtype='html')
        self.assertEqual(imap.human_body(message), 'Обычный ответ')
        message.set_payload(message.get_payload()[1:])
        self.assertEqual(imap.human_body(message), 'HTML ответ')
        message['Auto-Submitted'] = 'auto-replied'
        self.assertEqual(imap.human_body(message), '')
        attached = parse_message(b'Content-Type: text/html\r\nContent-Disposition: attachment\r\n\r\n<p>Attachment</p>')
        self.assertEqual(imap.human_body(attached), '')

    def test_conflicting_message_ids_reach_transactional_sql_arbiter_without_client_dedup(self):
        class Threads(Connection):
            def execute(self, sql, args=()):
                if 'FROM contact_requests r WHERE id=ANY' in sql:
                    return Result([{'id': 1, 'email': 'client@fixture.invalid'}, {'id': 2, 'email': 'client@fixture.invalid'}])
                return super().execute(sql, args)
        class Remote:
            def select(self, *args, **kwargs): return 'OK', []
            def response(self, name): return name, [b'4' if name == 'UIDVALIDITY' else b'3']
            def uid(self, command, span, fields):
                def message(uid, body=True):
                    header = ('From: i@ooo-skmoscow.ru\r\nTo: client@fixture.invalid\r\nMessage-ID: <collision@fixture.invalid>\r\nIn-Reply-To: <skm-contact-%d@service-skm.ru>\r\n\r\n' % uid).encode()
                    return header + (('Answer%d' % uid).encode() if body else b'')
                if 'HEADER.FIELDS' in fields:
                    return 'OK', [(('1 (UID %d RFC822.SIZE 256)' % uid).encode(), message(uid, False)) for uid in (1, 2)]
                uid = int(span)
                return 'OK', [(('1 (UID %d)' % uid).encode(), message(uid))]
        connection = Threads()
        self.assertEqual(imap.sync_folder(connection, Remote(), 'Sent', True, time.monotonic() + 10), 2)
        rows = [args for sql, args in connection.calls if 'skm_mail_observe' in sql]
        self.assertEqual([row[4] for row in rows], ['<collision@fixture.invalid>'] * 2)
        self.assertEqual([row[7] for row in rows], [1, 2])
        self.assertNotEqual(rows[0][5], rows[1][5])
        self.assertEqual([row[8] for row in rows], ['Answer1', 'Answer2'])
        # Preliminary parser classification is not the final database verdict.
        self.assertEqual([row[6] for row in rows], ['sent_observed'] * 2)

    def test_exact_thread_direction_and_system_messages(self):
        known={'<skm-contact-8@service-skm.ru>':{'id':8,'email':'client@fixture.invalid'}}
        raw=b'From: client@fixture.invalid\r\nTo: i@ooo-skmoscow.ru\r\nIn-Reply-To: <skm-contact-8@service-skm.ru>\r\nMessage-ID: <inbound@fixture.invalid>\r\n\r\nHuman answer\r\n> quoted\r\n'
        message=parse_message(raw)
        self.assertEqual(imap.match_message(message,known)[0],'inbound')
        self.assertEqual(imap.human_body(message),'Human answer')
        message['Auto-Submitted']='auto-replied';self.assertEqual(imap.match_message(message,known)[0],'system')
        del message['To'];message['Cc']='i@ooo-skmoscow.ru';self.assertNotEqual(imap.match_message(message,known)[0],'inbound')
    def test_all_bounded_references_and_duplicate_singletons_stay_ambiguous(self):
        known = {'<first@fixture.invalid>': {'id': 1, 'email': 'client@fixture.invalid'}, '<last@fixture.invalid>': {'id': 2, 'email': 'client@fixture.invalid'}}
        refs = ['<first@fixture.invalid>'] + ['<other%d@fixture.invalid>' % i for i in range(11)] + ['<last@fixture.invalid>']
        raw = ('From: client@fixture.invalid\r\nTo: i@ooo-skmoscow.ru\r\nMessage-ID: <incoming@fixture.invalid>\r\nReferences: ' + ' '.join(refs) + '\r\n\r\nHuman answer').encode()
        message = parse_message(raw)
        self.assertEqual(len(imap.references(message)), 13)
        self.assertEqual(imap.match_message(message, known)[0], 'ambiguous')
        duplicate = parse_message(b'From: client@fixture.invalid\r\nTo: i@ooo-skmoscow.ru\r\nMessage-ID: <one@fixture.invalid>\r\nMessage-ID: <two@fixture.invalid>\r\nIn-Reply-To: <first@fixture.invalid>\r\n\r\nHuman answer')
        self.assertEqual(imap.match_message(duplicate, known)[0], 'ambiguous')

    def test_confirmed_archive_uses_exact_admitted_rfc_bytes_and_no_smtp(self):
        item=job();item['rfc_bytes']=reply_bytes(item);item['body']='changed view must not regenerate stored payload'
        connection=Connection(item)
        class Remote:
            def append(self,folder,flags,date,raw):self.raw=raw;return 'OK',[]
        remote=Remote()
        with patch.dict(imap.os.environ,{'SKM_TELEGRAM_SENT_ARCHIVE':'true'}):self.assertEqual(imap.archive_confirmed(connection,remote,'Sent'),1)
        self.assertEqual(remote.raw,item['rfc_bytes'])
        self.assertTrue(any(args and args[0]=='done' for sql,args in connection.calls if 'SET state=%s' in sql))
    def test_huge_header_is_bounded_poison_and_gap_range_advances(self):
        connection=Connection()
        class Remote:
            def select(self,*args,**kwargs):return 'OK',[]
            def response(self,name):return name,[b'4' if name=='UIDVALIDITY' else b'3']
            def uid(self,command,span,fields):
                self.fields=fields
                if '<0.65537>' not in fields:raise AssertionError('unbounded header request')
                return 'OK',[(b'1 (UID 1 RFC822.SIZE 999999 BODY[HEADER.FIELDS] {65537}',b'X'*65537),b')']
        remote=Remote();self.assertEqual(imap.sync_folder(connection,remote,'INBOX',False,time.monotonic()+10),1)
        observations=[args for sql,args in connection.calls if 'skm_mail_observe' in sql]
        self.assertEqual(observations[0][6],'poison')
        cursor=[args for sql,args in connection.calls if 'SET live_uid=' in sql]
        self.assertEqual(cursor[-1][0],2)
        self.assertEqual(imap.uid_range(0,10000),(1,200));self.assertIsNone(imap.uid_range(5,5))

if __name__=='__main__':unittest.main()
