"""The one place collected notices are cleaned, matched and stored.

Every collector goes through here, so the same text always gives the same
content_hash, and a new source needs no change to the others (FR-NTC-04).
"""

import hashlib
import html
import http.client
import json
import os
import re
import sys
import time
import unicodedata
import urllib.request
from collections import Counter
from datetime import timedelta, timezone

import psycopg

DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
)
MODEL_URL = os.environ.get("MODEL_URL", "http://127.0.0.1:8100")
MODEL_TIMEOUT = 5
DHAKA = timezone(timedelta(hours=6))
MAX_TITLE = 300
MAX_BODY = 8000
# The same notice reaches two channels within days, and it is often reposted later as
# a new notice. Wrongly merging two notices is the worse error (AI-NTC-03), so this
# stays narrow until the duplicate model replaces it.
MERGE_WINDOW = timedelta(days=3)
# A short title such as "Notice" or "Class Routine" says nothing about which notice it is
MIN_TITLE_KEY = 20
# Letters a text needs before the model may compare it. "Suspension of Classes" or a
# caption such as "see the attached file" says nothing about which notice it is.
MIN_MODEL_TEXT = 40
MODEL_TEXT_LIMIT = 1500  # the model reads no more than this
MAX_CANDIDATES = 200

# Title keyword -> our notice category. First match wins; Exam Schedule forces 'exam'.
# NOTE: English only, so Bangla titles land in general until the notice model exists.
KEYWORDS = [
    (
        "holiday",
        [
            "holiday",
            "closed",
            "closure",
            "puja",
            "eid",
            "vacation",
            "uprising",
            "mourning",
        ],
    ),
    ("result", ["result", "published result", "gpa"]),
    ("exam", ["exam", "examination", "routine", "midterm", "mid-term", "final"]),
    ("admission", ["admission", "admit", "waiver", "scholarship"]),
    ("payment", ["fee", "payment", "tuition", "installment", "dues"]),
    (
        "event",
        [
            "seminar",
            "workshop",
            "orientation",
            "celebrat",
            "program",
            "fest",
            "competition",
            "lecture",
        ],
    ),
]


def ask_model(path: str, payload: dict):
    """One call to the model service, or None if it cannot answer.

    Collection must never stop because a model is down: a notice saved with a keyword
    category can be corrected later with website.py --reclassify.
    """
    try:
        request = urllib.request.Request(
            MODEL_URL + path,
            data=json.dumps(payload).encode(),
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(request, timeout=MODEL_TIMEOUT) as response:
            return json.load(response)
    except (OSError, ValueError, http.client.HTTPException) as error:
        print(f"model service: {path} failed, {type(error).__name__}", file=sys.stderr)
        return None


def model_reading(n):
    payload = {"title": n["title"], "body": n["body"]}
    # The site's own filing beats any guess: exam schedules and class routines both
    # belong under the exam category (there is no separate routine category)
    url = n.get("original_url") or ""
    if "/exam_schedule/" in url or "/class_routine/" in url:
        payload["category"] = "exam"
    return ask_model("/notice", payload)


def read_notice(n):
    """Category and audience from the model. The keyword category stays if it is down."""
    found = model_reading(n) or {
        "category": n["category"],
        "department": None,
        "batch": None,
    }
    return {
        **n,
        "category": found["category"],
        # The model names a department when the notice does; a source an admin set for
        # one department (a CSE channel) gives its own when the model finds none
        "department": found["department"] or n.get("department"),
        "batch": found["batch"],
    }


def connect():
    # Autocommit, so each conn.transaction() block is a real commit of its own
    return psycopg.connect(DATABASE_URL, autocommit=True)


def strip_tags(s: str) -> str:
    # Tags go first, so an escaped "&lt;b&gt;" stays text. Unescaping then turns
    # &nbsp; into a real space character, which the last step collapses.
    text = html.unescape(re.sub(r"<[^>]+>", " ", s))
    return re.sub(r"\s+", " ", text).replace("\x00", "").strip()


def categorize(title: str, source_category: str = "") -> str:
    if source_category.strip().lower() == "exam schedule":
        return "exam"
    low = title.lower()
    for cat, words in KEYWORDS:
        if any(w in low for w in words):
            return cat
    return "general"


def content_hash(title: str, published, body: str | None) -> str:
    # Whitespace is collapsed so a post that keeps its line breaks hashes like a page
    # that does not. Do not change this: stored hashes must keep matching.
    day = published.astimezone(DHAKA).date() if published else ""
    text = re.sub(r"\s+", " ", f"{title}|{day}|{body or ''}")
    return hashlib.sha256(text.encode()).hexdigest()


def title_key(title: str) -> str:
    """Title without case, spacing or punctuation, for comparing across sources."""
    text = unicodedata.normalize("NFKC", title).casefold()
    # Bangla vowel signs are marks, not letters. Dropping them would make different
    # words equal, so they stay.
    return "".join(
        c for c in text if c.isalnum() or unicodedata.category(c).startswith("M")
    )


def comparable(title, body):
    return len(title_key(f"{title} {body or ''}")) >= MIN_MODEL_TEXT


def find_same_notice(cur, source_id, n):
    cur.execute(
        "select id, trust from public.notices where content_hash = %s",
        (n["content_hash"],),
    )
    row = cur.fetchone()
    if row:
        # The very same text and day, so an official source can vouch for all of it
        if n["trust"] == "official" and row[1] != "official":
            cur.execute(
                "update public.notices set trust = 'official' where id = %s", (row[0],)
            )
        return row[0]

    if n["published_at"] is None:
        return None

    # Only across sources: one source publishing a title twice means two notices.
    # An official post never joins an unverified notice, because its source would then
    # vouch for text nobody checked, and its readers would see Unverified.
    cur.execute(
        """
        select n.id, n.title, n.body
        from public.notices n
        where n.published_at between %(at)s - %(window)s and %(at)s + %(window)s
          and (n.trust = 'official' or %(trust)s::text = 'unverified')
          and not exists (
            select 1 from public.notice_sources ns
            where ns.notice_id = n.id and ns.source_id = %(source)s
          )
        order by abs(extract(epoch from n.published_at - %(at)s))
        limit %(limit)s
        """,
        {
            "at": n["published_at"],
            "window": MERGE_WINDOW,
            "trust": n["trust"],
            "source": source_id,
            "limit": MAX_CANDIDATES,
        },
    )
    candidates = cur.fetchall()
    key = title_key(n["title"])
    if len(key) >= MIN_TITLE_KEY:
        for notice_id, title, _ in candidates:
            if title_key(title) == key:
                return notice_id

    # A wrong merge is the worse error, so only texts that say enough are compared
    others = [row for row in candidates if comparable(row[1], row[2])]
    if not others or not comparable(n["title"], n["body"]):
        return None
    found = ask_model(
        "/duplicate",
        {
            "notice": {
                "title": n["title"],
                "body": (n["body"] or "")[:MODEL_TEXT_LIMIT],
            },
            "candidates": [
                {
                    "id": str(notice_id),
                    "title": title,
                    "body": (body or "")[:MODEL_TEXT_LIMIT],
                }
                for notice_id, title, body in others
            ],
        },
    )
    return found["id"] if found else None


def save_notice(cur, source_id, n) -> str:
    """Store one collected item. Returns 'known', 'merged' or 'new'.

    Safe to repeat: the unique keys, not this function's checks, are what stop two
    overlapping runs from storing a notice twice.
    """
    cur.execute(
        "select 1 from public.notice_sources where source_id = %s and external_id = %s",
        (source_id, n["external_id"]),
    )
    if cur.fetchone():
        return "known"

    notice_id = find_same_notice(cur, source_id, n)
    outcome = "merged"
    if notice_id is None:
        outcome = "new"
        cur.execute(
            "insert into public.notices "
            "(title, body, published_at, category, department, batch, trust, "
            "original_url, attachment_url, content_hash) "
            "values (%(title)s, %(body)s, %(published_at)s, %(category)s, %(department)s, "
            "%(batch)s, %(trust)s, %(original_url)s, %(attachment_url)s, %(content_hash)s) "
            "on conflict (content_hash) do nothing returning id",
            read_notice(n),
        )
        row = cur.fetchone()
        if row:
            notice_id = row[0]
        else:
            # Another run stored it a moment ago
            outcome = "merged"
            cur.execute(
                "select id from public.notices where content_hash = %s",
                (n["content_hash"],),
            )
            notice_id = cur.fetchone()[0]

    cur.execute(
        "insert into public.notice_sources (notice_id, source_id, external_id, url) "
        "values (%s, %s, %s, %s) on conflict (source_id, external_id) do nothing",
        (notice_id, source_id, n["external_id"], n["original_url"]),
    )
    return outcome


def update_notice(cur, source_id, n) -> bool:
    """Apply an edit. Only the source that created a notice may change its text.

    With the model down the stored reading stays: a typo fix must not lose the audience.
    A private channel has no URL to prove it created a notice, so it must be the only source.
    """
    found = model_reading(n)
    cur.execute(
        """
        update public.notices target
        set title = %(title)s, body = %(body)s,
            category = case when %(read)s then %(category)s::public.ask_mu_notice_category
                            else target.category end,
            department = case when %(read)s then %(department)s::public.ask_mu_department
                              else target.department end,
            batch = case when %(read)s then %(batch)s else target.batch end,
            content_hash = %(content_hash)s
        from public.notice_sources ns
        where ns.notice_id = target.id
          and ns.source_id = %(source)s and ns.external_id = %(external_id)s
          and target.created_by is null
          and target.original_url is not distinct from ns.url
          and (ns.url is not null or not exists (
            select 1 from public.notice_sources other
            where other.notice_id = target.id and other.source_id <> ns.source_id
          ))
          and target.content_hash <> %(content_hash)s
        """,
        {
            **n,
            "source": source_id,
            "read": found is not None,
            "category": (found or n)["category"],
            "department": (found or {}).get("department"),
            "batch": (found or {}).get("batch"),
        },
    )
    return cur.rowcount > 0


def reclassify(conn) -> Counter:
    """Read every collected notice again, after a new model or a run without the service.

    Notices added by people keep what they chose, even after the person deletes their
    account: created_by empties then, and created_by_role stays.
    """
    rows = conn.execute(
        "select id, title, body, original_url from public.notices "
        "where created_by is null and created_by_role is null"
    ).fetchall()
    counts = Counter()
    for notice_id, title, body, url in rows:
        found = model_reading({"title": title, "body": body, "original_url": url})
        if found is None:
            raise SystemExit(
                "The model service is not answering, so nothing more changed"
            )
        conn.execute(
            "update public.notices set category = %s, department = %s, batch = %s "
            "where id = %s",
            (found["category"], found["department"], found["batch"], notice_id),
        )
        counts[found["category"]] += 1
    return counts


def mark_success(conn, source_ids) -> None:
    conn.execute(
        "update public.sources set last_success_at = now() where id = any(%s)",
        (source_ids,),
    )


def mark_failure(conn, source_ids, error) -> None:
    # last_error stays after the next success. It goes with last_failure_at, as the
    # latest failure, and comparing the two times tells whether it is still happening.
    conn.execute(
        "update public.sources set last_failure_at = now(), last_error = %s "
        "where id = any(%s)",
        (str(error)[:500], source_ids),
    )


# Batch 23: how often lives in the database, so an admin changes it without a deploy.
# Batch 24: so does every source; a collector runs each of its kind that is due.
TICK_SECONDS = 15
LISTINGS = "kind = 'website' and not config ? 'page_check'"
PAGE_CHECK = "config ? 'page_check'"


def claim_run(conn, which):
    """Start one run if a source of this kind is due: its interval has passed since its last
    run, or an admin asked for one (Fetch now). Marking it started shows Fetching on the
    admin page and keeps the next tick from starting it again. A paused or archived source
    is never due. Returns the source, or None."""
    row = conn.execute(
        "update public.sources set run_started_at = now() where id = ("
        f"select id from public.sources where {which} "
        "and is_active and archived_at is null and every_minutes is not null "
        "and (run_started_at is null or fetch_requested_at > run_started_at "
        "or run_started_at <= now() - make_interval(mins => every_minutes)) "
        "order by run_started_at nulls first limit 1 for update skip locked) "
        "returning id, name, url, config, delay_seconds, pages_per_run"
    ).fetchone()
    if row is None:
        return None
    keys = ("id", "name", "url", "config", "delay", "pages")
    return dict(zip(keys, row))


def run_when_due(which, run_once, tick=TICK_SECONDS, also=None):
    """A collector's loop, until stopped: every tick, run each due source (and `also`,
    such as tests an admin asked for)."""
    # A source that is not due logs nothing, so a restart would otherwise look silent
    print(f"loop started, looking every {tick} s", flush=True)
    while True:
        try:
            with connect() as conn:
                if also:
                    also(conn)
                while (source := claim_run(conn, which)) is not None:
                    run_once(conn, source)
        except psycopg.Error as error:
            print(f"collector failed: {error}", file=sys.stderr)
        time.sleep(tick)
