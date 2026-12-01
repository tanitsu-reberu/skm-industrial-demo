"""Separate company-reply queue; never imports or changes the old notification mailer."""
import os
import smtplib
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from telegram_mail_common import MAILBOX, database, credential, reply_bytes, tls_context

def submit(job, password, smtp_factory=smtplib.SMTP_SSL):
    """Explicit DATA boundary distinguishes known pre-submit errors from uncertainty."""
    data_started = False
    accepted = False
    try:
        raw = bytes(job['rfc_bytes']) if job.get('rfc_bytes') is not None else reply_bytes(job)
        with smtp_factory('smtp.yandex.ru', 465, context=tls_context(), timeout=20) as smtp:
            smtp.login(MAILBOX, password)
            code, _ = smtp.mail(MAILBOX)
            if code != 250:
                return ('retry_wait' if 400 <= code < 500 else 'failed'), 'SMTP_REJECTED'
            code, _ = smtp.rcpt(job['recipient'])
            if code not in (250, 251):
                return ('retry_wait' if 400 <= code < 500 else 'failed'), 'RECIPIENT_REJECTED'
            data_started = True
            code, _ = smtp.data(raw)
            if code == 250:
                accepted = True
                return 'smtp_confirmed', None
            return ('retry_wait' if 400 <= code < 500 else 'failed'), 'SMTP_REJECTED'
    except smtplib.SMTPAuthenticationError:
        return 'failed', 'SMTP_AUTH'
    except smtplib.SMTPDataError as error:
        return ('retry_wait' if 400 <= error.smtp_code < 500 else 'failed'), 'SMTP_REJECTED'
    except (TimeoutError, OSError, smtplib.SMTPException):
        if accepted:
            return 'smtp_confirmed', None
        return ('uncertain', 'DATA_UNCERTAIN') if data_started else ('retry_wait', 'CONNECT_FAILED')
    except Exception:
        return ('smtp_confirmed', None) if accepted else ('failed', 'CONFIGURATION')

def run(connection, password, smtp_factory=smtplib.SMTP_SSL):
    with connection.transaction():
        jobs = connection.execute('SELECT * FROM skm_reply_claim()').fetchall()
    for candidate in jobs:
        try:
            raw = bytes(candidate['rfc_bytes']) if candidate.get('rfc_bytes') is not None else reply_bytes(candidate)
        except Exception:
            with connection.transaction():
                connection.execute("SELECT skm_reply_result(%s,%s,'failed','CONFIGURATION')", (candidate['id'], candidate['claim_id']))
            continue
        with connection.transaction():
            job = connection.execute('SELECT * FROM skm_reply_dispatch(%s,%s,%s)', (candidate['id'], candidate['claim_id'], raw)).fetchone()
        if not job:
            continue
        outcome, error = submit(job, password, smtp_factory)
        # If acceptance ACK fails, the durable dispatch marker becomes uncertain on expiry.
        with connection.transaction():
            connection.execute('SELECT skm_reply_result(%s,%s,%s,%s)', (job['id'], job['claim_id'], outcome, error))
    return len(jobs)

def main():
    if os.environ.get('SKM_TELEGRAM_MAIL_ENABLED') != 'true':
        return 0
    password = credential('smtp-password')
    with database('skm_site_reply') as connection:
        run(connection, password)
    return 0

if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception:
        print('Reply worker unavailable.', file=sys.stderr)
        sys.exit(1)
