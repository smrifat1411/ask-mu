"""Monitor (NFR-OPS-01): checks Ask MU every 5 minutes and tells the admin on Telegram.

    python monitor.py          every 5 minutes, until stopped
    python monitor.py --once   one round, printed

Every 15 seconds it also tells the database whether alerts can go out (never the token),
sends a test alert when an admin asks for one on the Sources page (Batch 23), reads the
alert rules set there, and tests a Telegram channel an admin wants to add (Batch 24).

A check that fails two rounds in a row (the default rule) sends an alert, so the admin
hears within 10 minutes and one blip wakes nobody. Recovery sends one more message. When a heartbeat URL
is set, it is pinged after every round; that outside service alerts when the pings stop,
which covers the whole server going down.
"""

import argparse
import json
import os
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import psycopg
import psycopg.types.json

SITE_URL = os.environ.get("SITE_URL", "http://localhost:3100")
PUBLIC_KEY = os.environ.get("PUBLIC_KEY", "")
MODEL_URL = os.environ.get("MODEL_URL", "http://127.0.0.1:8100")
TELEGRAM_BOT_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")
ALERT_CHAT_ID = os.environ.get("ALERT_CHAT_ID", "")
HEARTBEAT_URL = os.environ.get("HEARTBEAT_URL", "")
# The collector login: only for the two calls in tick(). Without it, no tick.
DATABASE_URL = os.environ.get("DATABASE_URL", "")
# Laptop only: Caddy's own certificate authority, made at Caddy's first start
EXTRA_CA_FILE = os.environ.get("EXTRA_CA_FILE", "")
BACKUPS = Path(os.environ.get("BACKUPS", "/backups"))

TICK_SECONDS = 15
# The alert rules, as an admin set them on the Sources page; these are the defaults until
# the first tick reads them (and all there is without a database login). A daily backup,
# plus two hours for a slow one.
RULES = {"every": 300, "after": 2, "backup": 26 * 3600}


def fetch(url, data=None, headers=None):
    tls = ssl.create_default_context()
    if EXTRA_CA_FILE and Path(EXTRA_CA_FILE).exists():
        tls.load_verify_locations(EXTRA_CA_FILE)
    request = urllib.request.Request(url, data=data, headers=headers or {})
    with urllib.request.urlopen(request, timeout=20, context=tls) as response:
        return json.loads(response.read() or b"null")


def check_site():
    """The public address, so Caddy, the certificate and the app are all in the path."""
    if not fetch(f"{SITE_URL}/api/healthcheck")["services"]["database"]:
        return "the app cannot read the database"


def check_models():
    fetch(f"{MODEL_URL}/health")


def check_sources():
    """A collector that keeps failing shows here as a source with no recent success."""
    behind = fetch(
        f"{SITE_URL}/rest/v1/rpc/ask_mu_sources_behind",
        data=b"{}",
        headers={"apikey": PUBLIC_KEY, "Content-Type": "application/json"},
    )
    if behind:
        return "no recent success from " + ", ".join(
            source["name"] for source in behind
        )


def check_backup():
    newest = max((dump.stat().st_mtime for dump in BACKUPS.glob("*.dump")), default=0)
    if time.time() - newest > RULES["backup"]:
        return f"no backup in the last {RULES['backup'] // 3600} hours"


CHECKS = {
    "site": check_site,
    "model service": check_models,
    "sources": check_sources,
    "backups": check_backup,
}


def alert(text):
    """Returns why it was not sent, or None when it was."""
    print(f"ALERT {text}", flush=True)
    if not (TELEGRAM_BOT_TOKEN and ALERT_CHAT_ID):
        return "alerts are not set up"
    try:
        fetch(
            f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage",
            data=json.dumps({"chat_id": ALERT_CHAT_ID, "text": text}).encode(),
            headers={"Content-Type": "application/json"},
        )
    except Exception as error:
        # The error names no token: urllib reports the status, not the address
        print(f"Alert not sent: {type(error).__name__}: {error}", flush=True)
        return f"{type(error).__name__}: {error}"


def run_round(fails):
    """One pass over every check. `fails` counts failed rounds in a row, per check."""
    for name, check in CHECKS.items():
        try:
            problem = check()
        except Exception as error:
            problem = f"{type(error).__name__}: {error}"
        if problem:
            fails[name] = fails.get(name, 0) + 1
            if fails[name] == RULES["after"]:
                alert(f"Ask MU: {name} failing. {problem}")
        else:
            if fails.get(name, 0) >= RULES["after"]:
                alert(f"Ask MU: {name} working again.")
            fails[name] = 0
        print(f"{name}: {problem or 'ok'}", flush=True)
    if HEARTBEAT_URL:
        try:
            urllib.request.urlopen(HEARTBEAT_URL, timeout=10).close()
        except Exception as error:
            print(f"Heartbeat not sent: {type(error).__name__}", flush=True)


def test_channel(address, get=fetch):
    """Can the bot see this channel, and is it an admin there (the only way a bot gets a
    channel's posts)? Without a token it cannot ask, and says so: the admin may still save."""
    if not TELEGRAM_BOT_TOKEN:
        return "unchecked", None, None
    api = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}"
    try:
        chat = get(f"{api}/getChat?chat_id={urllib.parse.quote(address)}")["result"]
        me = get(f"{api}/getMe")["result"]
        member = get(f"{api}/getChatMember?chat_id={chat['id']}&user_id={me['id']}")["result"]
    except urllib.error.HTTPError:
        # Telegram answers 400 for a chat the bot cannot see. The error names no token.
        return "failed", None, "ask_mu_test_telegram_unseen"
    except (OSError, ValueError, KeyError, TypeError):
        return "failed", None, "ask_mu_test_unreachable"
    if chat.get("type") != "channel":
        return "failed", None, "ask_mu_test_telegram_not_channel"
    if member.get("status") not in ("administrator", "creator"):
        return "failed", {"title": chat.get("title")}, "ask_mu_test_telegram_not_admin"
    found = {"chat_id": str(chat["id"]), "username": chat.get("username"), "title": chat.get("title")}
    return "ok", {k: v for k, v in found.items() if v}, None


def run_channel_tests(conn, get=fetch):
    while True:
        row = conn.execute(
            "update public.source_tests set started_at = now() where id = ("
            "select id from public.source_tests where kind = 'telegram' and started_at is null "
            "and requested_at > now() - interval '2 minutes' "
            "order by requested_at limit 1 for update skip locked) returning id, address"
        ).fetchone()
        if row is None:
            return
        state, result, error = test_channel(row[1], get)
        conn.execute(
            "update public.source_tests set finished_at = now(), state = %s, result = %s, "
            "error = %s where id = %s",
            (state, psycopg.types.json.Jsonb(result) if result else None, error, row[0]),
        )
        print(f"channel test: {error or state}", flush=True)


def tick():
    """Says whether alerts can go out, reads the alert rules, sends a test alert an admin
    asked for, and tests channels. The database being down must not stop the checks,
    which are what notices that."""
    if not DATABASE_URL:
        return
    try:
        with psycopg.connect(DATABASE_URL, autocommit=True) as conn:
            ready = bool(TELEGRAM_BOT_TOKEN and ALERT_CHAT_ID)
            waiting, every, after, backup = conn.execute(
                "select * from public.ask_mu_monitor_tick(%s)", (ready,)
            ).fetchone()
            RULES.update(every=every * 60, after=after, backup=backup * 3600)
            if waiting:
                problem = alert("Ask MU: test alert from the Sources page. Alerts reach this chat.")
                conn.execute("select public.ask_mu_test_alert_done(%s)", (problem,))
            run_channel_tests(conn)
    except Exception as error:
        print(f"Tick failed: {type(error).__name__}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--once", action="store_true", help="one round, then stop")
    args = parser.parse_args()
    fails = {}
    next_round = 0.0
    while True:
        if time.monotonic() >= next_round:
            run_round(fails)
            if args.once:
                return
            next_round = time.monotonic() + RULES["every"]
        tick()
        time.sleep(TICK_SECONDS)


if __name__ == "__main__":
    main()
