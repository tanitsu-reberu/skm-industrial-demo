"""Bounded credential, MIME and parameterized PostgreSQL helpers for the new services."""
from contextlib import contextmanager
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from email.utils import getaddresses, format_datetime
from datetime import datetime, timezone
import hashlib
import os
from pathlib import Path
import re
import ssl
from html.parser import HTMLParser

MAILBOX = 'i@ooo-skmoscow.ru'
MESSAGE_ID = re.compile(r'<[A-Za-z0-9.!#$%&\x27*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+>')

class SafeFailure(Exception):
    pass

def require(value, code='CONFIGURATION'):
    if not value:
        raise SafeFailure(code)

def credential(name):
    require(name in {'smtp-password', 'imap-password'})
    directory = Path(os.environ.get('CREDENTIALS_DIRECTORY', '/nonexistent'))
    target = directory / name
    require(directory.is_absolute() and not target.is_symlink())
    data = target.read_bytes()
    require(0 < len(data) <= 4096 and b'\0' not in data)
    return data.decode('utf-8').rstrip('\r\n')

@contextmanager
def database(role):
    require(role in {'skm_site_reply', 'skm_site_imap'})
    import psycopg
    from psycopg.rows import dict_row
    with psycopg.connect(dbname='skm_site', user=role, host='/var/run/postgresql',
                         connect_timeout=5, row_factory=dict_row, autocommit=True,
                         options='-c lock_timeout=5000 -c statement_timeout=15000') as connection:
        yield connection

def addresses(value):
    return [address.lower() for _, address in getaddresses([str(value or '')])]

def valid_recipient(value):
    return (isinstance(value, str) and len(value) <= 254 and
            not re.search(r'[\r\n\0\s<>(),;:]', value) and '..' not in value and
            re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}", value) is not None)

def checked_ids(values):
    require(isinstance(values, (list, tuple)) and len(values) <= 12)
    result = []
    for value in values:
        require(isinstance(value, str) and len(value) <= 254 and MESSAGE_ID.fullmatch(value))
        if value not in result:
            result.append(value)
    return result

def reply_bytes(job):
    require(valid_recipient(job['recipient']))
    body = job['body']
    require(isinstance(body, str) and 1 <= len(body) <= 12000 and len(body.encode()) <= 49152 and '\0' not in body)
    message_id, parent = checked_ids([job['message_id'], job['parent_message_id']])
    references = checked_ids([*job.get('reference_ids', []), parent])
    message = EmailMessage(policy=policy.SMTP)
    message['From'] = MAILBOX
    message['Reply-To'] = MAILBOX
    message['To'] = job['recipient']
    message['Subject'] = 'Ответ на заявку СКМ'
    message['Message-ID'] = message_id
    created = job.get('created_at')
    if isinstance(created, str):
        created = datetime.fromisoformat(created.replace('Z', '+00:00'))
    require(isinstance(created, datetime))
    message['Date'] = format_datetime(created.astimezone(timezone.utc))
    message['In-Reply-To'] = parent
    message['References'] = ' '.join(references)
    message.set_content(body, charset='utf-8')
    raw = message.as_bytes()
    require(len(raw) <= 131072)
    return raw

def parse_message(raw):
    require(len(raw) <= 262144, 'BODY_LIMIT')
    return BytesParser(policy=policy.default).parsebytes(raw)

class _ReplyHTML(HTMLParser):
    """Extract inert text; never render markup or retrieve remote resources."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.stack = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        markers = (values.get('class', '') + ' ' + values.get('id', '')).lower()
        hidden = tag in {'script', 'style', 'head', 'blockquote', 'template'} or any(
            marker in markers for marker in ('gmail_quote', 'yandex_mail_quote', 'yahoo_quoted', 'moz-cite-prefix'))
        if tag not in {'br', 'img', 'hr', 'meta', 'link', 'input', 'wbr', 'source', 'area', 'base', 'embed', 'param', 'track', 'col'}:
            self.stack.append((tag, hidden))
            self.hidden += int(hidden)
        if not self.hidden and tag in {'br', 'p', 'div', 'li', 'tr', 'hr'}:
            self.parts.append('\n')

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, -1, -1):
            if self.stack[index][0] == tag:
                self.hidden -= sum(int(hidden) for _, hidden in self.stack[index:])
                del self.stack[index:]
                break
        if not self.hidden and tag in {'p', 'div', 'li', 'tr'}:
            self.parts.append('\n')

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def human_body(message):
    if str(message.get('Auto-Submitted', 'no')).lower() != 'no' or message.get_content_type() in {'multipart/report', 'message/delivery-status'}:
        return ''
    text = ''
    for kind in ('plain', 'html'):
        selected = message.get_body(preferencelist=(kind,)) if message.is_multipart() else message
        if not selected or selected.get_content_type() != 'text/' + kind or selected.get_content_disposition() == 'attachment':
            continue
        try:
            candidate = str(selected.get_content())[:262144]
        except (LookupError, UnicodeError):
            continue
        if kind == 'html':
            parser = _ReplyHTML()
            parser.feed(candidate)
            parser.close()
            candidate = ''.join(parser.parts)
        if candidate.strip():
            text = candidate
            break
    lines = []
    for line in str(text).replace('\r\n', '\n').splitlines():
        if re.match(r'^\s*(On .+wrote:|В .+писал|От:|From:|--\s*$)', line):
            break
        if not line.lstrip().startswith('>'):
            lines.append(line)
    return '\n'.join(lines).strip()[:12000]

def digest(raw):
    return hashlib.sha256(raw).hexdigest()

def tls_context():
    return ssl.create_default_context()
