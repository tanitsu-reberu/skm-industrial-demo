"""UID-first read-only Sent/inbound reconciliation; no IMAP SEARCH or mail Seen mutation."""
from datetime import datetime, timedelta, timezone
import imaplib
import os
import re
import ssl
import sys
import time
import uuid
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from telegram_mail_common import (MAILBOX, MESSAGE_ID, SafeFailure, require, addresses, credential,
                                  database, digest, human_body, parse_message, tls_context, reply_bytes)

HEADER_FIELDS = '(MESSAGE-ID IN-REPLY-TO REFERENCES FROM TO CC DATE AUTO-SUBMITTED CONTENT-TYPE)'

def uid_range(last, high, width=200):
    require(isinstance(last, int) and isinstance(high, int) and last >= 0 and high >= 0)
    return None if last >= high else (last + 1, min(high, last + width))

def references(message):
    values = []
    for header in ['In-Reply-To', 'References']:
        for value in MESSAGE_ID.findall(str(message.get(header, ''))):
            if value not in values:
                values.append(value)
    return values

def match_message(message, known, sent=False):
    ids = references(message)
    singleton_headers = ('Message-ID', 'In-Reply-To', 'References', 'From', 'To', 'Date', 'Auto-Submitted', 'Content-Type')
    if len(ids) > 12 or any(len(message.get_all(name, [])) > 1 for name in singleton_headers):
        return 'ambiguous', None, None
    contacts = {known[value]['id'] for value in ids if value in known}
    if len(contacts) != 1:
        return ('ambiguous' if contacts else 'unmatched'), None, None
    contact = next(row for row in known.values() if row['id'] in contacts)
    sender, recipients = addresses(message.get('From')), addresses(message.get('To'))
    client = (contact.get('email') or '').lower()
    own = str(message.get('Message-ID', '')) in known and known[str(message.get('Message-ID', ''))].get('own_archive')
    if own:
        return 'own_archive', contact['id'], ids[-1] if ids else None
    if str(message.get('Auto-Submitted', 'no')).lower() != 'no' or message.get_content_type() == 'multipart/report':
        return 'system', contact['id'], ids[-1]
    if sent and sender == [MAILBOX] and client and client in recipients:
        return 'sent_observed', contact['id'], ids[-1]
    if not sent and sender == [client] and MAILBOX in recipients and client:
        return 'inbound', contact['id'], ids[-1]
    return 'ambiguous', contact['id'], ids[-1]

def fetch_records(data):
    result = []
    for item in data or []:
        if not isinstance(item, tuple) or len(item) != 2 or not isinstance(item[0], bytes):
            continue
        match = re.search(rb'\bUID (\d+)\b', item[0])
        size = re.search(rb'RFC822.SIZE (\d+)\b', item[0])
        if match and isinstance(item[1], bytes):
            result.append((int(match[1]), int(size[1]) if size else len(item[1]), item[1]))
    return result

def known_threads(connection, ids):
    contact_ids = [int(match.group(1)) for value in ids if (match := re.fullmatch(r'<skm-contact-([1-9]\d*)@service-skm\.ru>', value))]
    rows = connection.execute("SELECT id,r.email AS email FROM contact_requests r WHERE id=ANY(%s)", (contact_ids,)).fetchall()
    known = {f"<skm-contact-{row['id']}@service-skm.ru>": row for row in rows}
    for row in connection.execute("SELECT m.message_id,m.contact_id AS id,r.email AS email,false AS own_archive FROM contact_messages m JOIN contact_requests r ON r.id=m.contact_id WHERE message_id=ANY(%s)", (ids,)).fetchall():
        known[row['message_id']] = row
    for row in connection.execute("SELECT j.message_id,j.contact_id AS id,j.recipient AS email,true AS own_archive FROM contact_reply_jobs j WHERE j.contact_id IS NOT NULL AND message_id=ANY(%s)", (ids,)).fetchall():
        known[row['message_id']] = row
    return known

def discover_folders(imap):
    explicit = os.environ.get('SKM_TELEGRAM_IMAP_SENT_FOLDER')
    code, rows = imap.list()
    require(code == 'OK', 'FOLDER_DISCOVERY')
    sent = None
    for raw in rows or []:
        if isinstance(raw, bytes) and b'\\Sent' in raw:
            match = re.search(rb'\)\s+(?:"[^"]*"|NIL)\s+"?([^"\r\n]+)"?$', raw)
            if match:
                sent = match.group(1).decode('utf-8')
    if explicit:
        require(not re.search(r'[\r\n\0]', explicit) and len(explicit) <= 128)
        sent = explicit
    require(sent is not None, 'SENT_MAPPING_REQUIRED')
    return [('INBOX', False), (sent, True)]

def sync_folder(connection, imap, folder, sent, budget_deadline):
    claim = uuid.uuid4()
    try:
        return _sync_folder(connection, imap, folder, sent, budget_deadline, claim)
    except Exception:
        # A disconnected read must not retain this worker's two-minute lease.
        # Only our claim can be released; no cursor is advanced on this path.
        try:
            with connection.transaction():
                connection.execute('UPDATE mailbox_sync_state SET lease_until=NULL WHERE mailbox=%s AND folder=%s AND claim_id=%s', (MAILBOX, folder, claim))
        except Exception:
            pass  # The bounded lease remains the fallback if PostgreSQL is down.
        raise

def _sync_folder(connection, imap, folder, sent, budget_deadline, claim):
    require(time.monotonic() < budget_deadline, 'DEADLINE')
    code, _ = imap.select(folder, readonly=True)
    require(code == 'OK', 'EXAMINE_FAILED')
    epoch_data = imap.response('UIDVALIDITY')[1]
    next_data = imap.response('UIDNEXT')[1]
    require(epoch_data and next_data, 'UID_METADATA')
    epoch, high = int(epoch_data[0]), int(next_data[0]) - 1
    with connection.transaction():
        connection.execute("INSERT INTO mailbox_sync_state(mailbox,folder,uidvalidity,live_uid,backfill_high,coverage) VALUES(%s,%s,%s,%s,%s,%s::jsonb) ON CONFLICT DO NOTHING", (MAILBOX, folder, epoch, high, high, '[{"kind":"bounded_initial_backfill","days":30}]'))
        state = connection.execute("UPDATE mailbox_sync_state SET claim_id=%s,lease_until=clock_timestamp()+interval '2 minutes' WHERE mailbox=%s AND folder=%s AND (lease_until IS NULL OR lease_until<clock_timestamp()) RETURNING *", (claim, MAILBOX, folder)).fetchone()
        if not state:
            return 0
        if state['uidvalidity'] != epoch:
            connection.execute("UPDATE mailbox_sync_state SET uidvalidity=%s,live_uid=%s,backfill_uid=0,backfill_high=%s,overlap_uid=0,coverage='[]' WHERE mailbox=%s AND folder=%s", (epoch, high, high, MAILBOX, folder))
            state = {**state, 'live_uid': high, 'backfill_uid': 0, 'backfill_high': high, 'overlap_uid': 0}
    selected = uid_range(state['live_uid'], high)
    mode = 'live'
    if selected is None and state['backfill_uid'] < state['backfill_high']:
        selected = uid_range(state['backfill_uid'], state['backfill_high'])
        mode = 'backfill'
    if selected is None:
        # Bounded overlap by UID numbers, not message counts; gaps remain covered.
        start = max(0, high - 1000, state['overlap_uid'])
        selected = uid_range(start, high)
        mode = 'overlap'
    if selected is None:
        with connection.transaction():
            connection.execute('UPDATE mailbox_sync_state SET lease_until=NULL WHERE mailbox=%s AND folder=%s AND claim_id=%s', (MAILBOX, folder, claim))
        return 0
    low, end = selected
    code, data = imap.uid('FETCH', f'{low}:{end}', f'(UID RFC822.SIZE INTERNALDATE BODY.PEEK[HEADER.FIELDS {HEADER_FIELDS}]<0.65537>)')
    require(code == 'OK', 'FETCH_FAILED')
    header_records = fetch_records(data)
    parsed_headers = {}
    poisoned_headers = set()
    for uid, _, raw in header_records:
        if len(raw) > 65536 or not (raw.endswith(b'\r\n\r\n') or raw.endswith(b'\n\n')):
            poisoned_headers.add(uid)
            parsed_headers[uid] = parse_message(b'\r\n')
        else:
            try:
                parsed_headers[uid] = parse_message(raw)
            except Exception:
                poisoned_headers.add(uid)
                parsed_headers[uid] = parse_message(b'\r\n')
    ids = list({value for header in parsed_headers.values() if len(references(header)) <= 12 for value in [*references(header), str(header.get('Message-ID', ''))] if MESSAGE_ID.fullmatch(value)})
    known = known_threads(connection, ids)
    internal_dates = {}
    for item in data or []:
        if isinstance(item, tuple) and isinstance(item[0], bytes):
            uid_match = re.search(rb'\bUID (\d+)\b', item[0])
            parsed_date = imaplib.Internaldate2tuple(item[0])
            if uid_match and parsed_date:
                internal_dates[int(uid_match.group(1))] = datetime.fromtimestamp(time.mktime(parsed_date), timezone.utc)
    observations: list[tuple[str, str, int, int, str | None, str, str, int | None, str | None, str | None, str]] = []
    cutoff = datetime.now(timezone.utc) - timedelta(days=30)
    for uid, size, raw_header in header_records:
        require(time.monotonic() < budget_deadline, 'DEADLINE')
        header = parsed_headers[uid]
        classification, contact, parent = match_message(header, known, sent)
        if uid in poisoned_headers:
            classification, contact, parent = 'poison', None, None
        body = None
        raw = raw_header
        if mode == 'backfill' and uid in internal_dates and internal_dates[uid] < cutoff:
            classification = 'outside_window'
        if contact and classification in {'inbound', 'sent_observed'}:
            if size > 262144:
                classification = 'poison'
            else:
                code, full = imap.uid('FETCH', str(uid), '(UID BODY.PEEK[]<0.262145>)')
                require(code == 'OK', 'BODY_FETCH_FAILED')
                records = fetch_records(full)
                require(len(records) == 1 and records[0][0] == uid, 'BODY_FETCH_FAILED')
                raw = records[0][2]
                if len(raw) > 262144:
                    classification = 'poison'
                else:
                    message = parse_message(raw)
                    classification, contact, parent = match_message(message, known, sent)
                    body = human_body(message)
                    if not body:
                        classification = 'system'
        message_id: str | None
        message_id = str(header.get('Message-ID', ''))
        if not MESSAGE_ID.fullmatch(message_id) or len(message_id) > 254:
            message_id = None
            classification = 'poison'
        observations.append((MAILBOX, folder, epoch, uid, message_id, digest(raw), classification, contact, body, parent, 'outbound' if sent else 'inbound'))
    with connection.transaction():
        lock = connection.execute('SELECT 1 FROM mailbox_sync_state WHERE mailbox=%s AND folder=%s AND claim_id=%s AND lease_until>clock_timestamp() FOR UPDATE', (MAILBOX, folder, claim)).fetchone()
        require(lock, 'LEASE_LOST')
        for values in observations:
            connection.execute('SELECT skm_mail_observe(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)', values)
        if mode == 'overlap':
            connection.execute('UPDATE mailbox_sync_state SET overlap_uid=%s,lease_until=NULL,updated_at=clock_timestamp() WHERE mailbox=%s AND folder=%s AND claim_id=%s', (0 if end >= high else end, MAILBOX, folder, claim))
        elif mode == 'backfill':
            connection.execute('UPDATE mailbox_sync_state SET backfill_uid=%s,lease_until=NULL,updated_at=clock_timestamp() WHERE mailbox=%s AND folder=%s AND claim_id=%s', (end, MAILBOX, folder, claim))
        else:
            connection.execute('UPDATE mailbox_sync_state SET live_uid=%s,lease_until=NULL,updated_at=clock_timestamp() WHERE mailbox=%s AND folder=%s AND claim_id=%s', (end, MAILBOX, folder, claim))
    return len(observations)

def archive_confirmed(connection, imap, folder):
    if os.environ.get('SKM_TELEGRAM_SENT_ARCHIVE') != 'true':
        return 0
    claim = uuid.uuid4()
    with connection.transaction():
        jobs = connection.execute("""WITH chosen AS (
            SELECT a.job_id FROM contact_reply_archives a JOIN contact_reply_jobs j ON j.id=a.job_id
            WHERE j.state='smtp_confirmed' AND a.state='pending' AND (a.next_attempt_at IS NULL OR a.next_attempt_at<=clock_timestamp())
            ORDER BY j.created_at LIMIT 4 FOR UPDATE OF a SKIP LOCKED)
            UPDATE contact_reply_archives a SET state='appending',claim_id=%s,lease_until=clock_timestamp()+interval '60 seconds',attempts=attempts+1
            FROM chosen WHERE a.job_id=chosen.job_id RETURNING a.job_id""", (claim,)).fetchall()
    for item in jobs:
        job = connection.execute("SELECT id,body,rfc_bytes,recipient,message_id,parent_message_id,reference_ids,created_at FROM contact_reply_jobs WHERE id=%s AND state='smtp_confirmed'", (item['job_id'],)).fetchone()
        if not job:
            continue
        seen = connection.execute('SELECT 1 FROM mailbox_observations WHERE mailbox=%s AND folder=%s AND message_id=%s LIMIT 1', (MAILBOX, folder, job['message_id'])).fetchone()
        state = 'done' if seen else 'uncertain'
        if not seen:
            try:
                require(job.get('rfc_bytes') is not None, 'ARCHIVE_PAYLOAD_MISSING')
                code, _ = imap.append(folder, None, None, bytes(job['rfc_bytes']))
                state = 'done' if code == 'OK' else 'failed'
            except (OSError, imaplib.IMAP4.error, SafeFailure):
                pass
        with connection.transaction():
            connection.execute('UPDATE contact_reply_archives SET state=%s,lease_until=NULL WHERE job_id=%s AND claim_id=%s', (state, job['id'], claim))
    # Unknown APPEND is reconciled from Sent observations, never blindly appended again.
    with connection.transaction():
        connection.execute("""UPDATE contact_reply_archives a SET state='done',lease_until=NULL FROM contact_reply_jobs j
          WHERE a.job_id=j.id AND a.state IN('appending','uncertain') AND EXISTS(
          SELECT 1 FROM mailbox_observations o WHERE o.mailbox=%s AND o.folder=%s AND o.message_id=j.message_id)""", (MAILBOX, folder))
    return len(jobs)

def run(connection, imap, deadline=None):
    deadline = deadline if deadline is not None else time.monotonic() + 110
    result = 0
    for folder, sent in discover_folders(imap):
        result += sync_folder(connection, imap, folder, sent, deadline)
        if sent and time.monotonic() < deadline:
            archive_confirmed(connection, imap, folder)
    return result

def main():
    if os.environ.get('SKM_TELEGRAM_MAIL_ENABLED') != 'true':
        return 0
    deadline = time.monotonic() + 90
    for attempt in range(2):
        try:
            with imaplib.IMAP4_SSL('imap.yandex.ru', 993, ssl_context=tls_context(), timeout=10) as imap:
                imap.sock.settimeout(20)
                imap.login(MAILBOX, credential('imap-password'))
                with database('skm_site_imap') as connection:
                    run(connection, imap, deadline)
            return 0
        except (OSError, imaplib.IMAP4.abort) as error:
            if attempt or time.monotonic() + 30 >= deadline:
                raise
            # Read-only UID reconciliation is idempotent. Unknown APPEND is
            # already tracked as uncertain and is never blindly repeated.
            print('IMAP reconnecting: ' + failure_code(error), file=sys.stderr)
            time.sleep(1)

def failure_code(error):
    # Operational diagnostics without exception messages, mailbox content,
    # credentials or SQL parameters.
    if isinstance(error, TimeoutError):
        return 'NETWORK_TIMEOUT'
    if isinstance(error, ssl.SSLError):
        return 'TLS_ERROR'
    if isinstance(error, imaplib.IMAP4.abort):
        return 'IMAP_DISCONNECTED'
    if isinstance(error, imaplib.IMAP4.error):
        return 'IMAP_REJECTED'
    if isinstance(error, SafeFailure) and re.fullmatch(r'[A-Z_]{1,48}', str(error)):
        return str(error)
    state = getattr(error, 'sqlstate', None)
    if isinstance(state, str) and re.fullmatch(r'[A-Z0-9]{5}', state):
        return 'DATABASE_' + state
    if isinstance(error, OSError):
        return 'NETWORK_OR_LOCAL_IO'
    return 'INTERNAL_ERROR'

if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as error:
        print('IMAP worker unavailable: ' + failure_code(error), file=sys.stderr)
        sys.exit(1)
