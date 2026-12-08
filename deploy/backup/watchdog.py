"""Run once per minute on an independent Linux host. See README.md."""
import fcntl
import json
import os
from pathlib import Path
import smtplib
import ssl
import subprocess
import time
from email.message import EmailMessage

ROOT = Path(os.environ.get("WATCHDOG_STATE", "/var/lib/skm-watchdog"))
STALE = 30 * 60
GRACE = int(os.environ.get("WATCHDOG_GRACE", "120"))


def probe(now):
    # A single transient SSH handshake is not evidence that the remote timer
    # stopped. Retry only transport failures; an actual stale/malformed stamp
    # remains a failure. The whole oneshot is still bounded to under a minute.
    for attempt in range(3):
        try:
            result = subprocess.run(
                ["ssh", "-F", "/etc/skm-watchdog/ssh.conf", "-o", "BatchMode=yes",
                 "-o", "StrictHostKeyChecking=yes", os.environ.get("WATCHDOG_TARGET", "backup-health"), "stamp"],
                check=True, timeout=12, capture_output=True, text=True)
            age = now - int(result.stdout.strip())
            return -60 <= age <= STALE
        except ValueError:
            return False
        except (OSError, subprocess.SubprocessError):
            if attempt < 2:
                time.sleep(1)
    return False


def notify(down):
    user = os.environ["SMTP_USER"]
    msg = EmailMessage()
    msg["Message-ID"] = "<skm-watchdog-" + ("down" if down else "up") + "-" + str(time.time_ns()) + "@service-skm.ru>"
    msg["From"] = user
    msg["To"] = "i@ooo-skmoscow.ru"
    msg["Subject"] = os.environ.get("WATCHDOG_PREFIX", "") + "СКМ — " + ("пропущена проверка резервных копий" if down else "проверка снова доступна")
    msg.set_content("Проверьте доступность резервного сервера и его health-таймер." if down
                    else "Свежая отметка работы health-таймера снова получена.")
    password = (Path(os.environ["CREDENTIALS_DIRECTORY"]) / "smtp-password").read_text().strip()
    with smtplib.SMTP_SSL("smtp.yandex.ru", 465, context=ssl.create_default_context(), timeout=20) as smtp:
        smtp.login(user, password)
        if smtp.send_message(msg):
            raise RuntimeError("mail_refused")


def advance(state, ok, now, send):
    healthy = state.get("healthy", 0) + 1 if ok else 0
    if ok and state.get("down", False) and healthy < 2:
        # Require two healthy observations before announcing recovery; a
        # single successful SSH probe must not generate a down/up mail storm.
        return {"since": state.get("since"), "down": True, "healthy": healthy}
    since = None if ok else state.get("since")
    if since is None and not ok:
        since = now
    down = not ok and now - since >= GRACE
    if down != state.get("down", False):
        send(down)
    return {"since": since, "down": down, "healthy": min(healthy, 2)}


def main():
    os.umask(0o077)
    with (ROOT / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        path = ROOT / "state.json"
        state = json.loads(path.read_text()) if path.exists() else {}
        now = int(time.time())
        new = advance(state, probe(now), now, notify)
        if new != state:
            tmp = ROOT / "state.tmp"
            tmp.write_text(json.dumps(new))
            tmp.replace(path)


if __name__ == "__main__":
    main()
