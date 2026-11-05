"""The one place collected notices are cleaned, matched and stored.

Every collector goes through here, so the same text always gives the same
content_hash, and a new source needs no change to the others (FR-NTC-04).
"""

import hashlib
import html
import os
import re
import unicodedata
from datetime import timedelta, timezone

import psycopg

DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
)
DHAKA = timezone(timedelta(hours=6))
MAX_TITLE = 300
MAX_BODY = 8000
# The same notice reaches two channels within days, and it is often reposted later as
# a new notice. Wrongly merging two notices is the worse error (AI-NTC-03), so this
# stays narrow until the duplicate model replaces it.
MERGE_WINDOW = timedelta(days=3)
# A short title such as "Notice" or "Class Routine" says nothing about which notice it is
MIN_TITLE_KEY = 20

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


def find_same_notice(cur, source_id, n):
    cur.execute(
        "select id from public.notices where content_hash = %s", (n["content_hash"],)
    )
    row = cur.fetchone()
    if row:
        return row[0]

    key = title_key(n["title"])
    if n["published_at"] is None or len(key) < MIN_TITLE_KEY:
        return None

    # Only across sources: one source publishing a title twice means two notices.
    # An official post never joins an unverified notice, because its source would then
    # vouch for text nobody checked, and its readers would see Unverified.
    cur.execute(
        """
        select n.id, n.title
        from public.notices n
        where n.published_at between %(at)s - %(window)s and %(at)s + %(window)s
          and (n.trust = 'official' or %(trust)s::text = 'unverified')
          and not exists (
            select 1 from public.notice_sources ns
            where ns.notice_id = n.id and ns.source_id = %(source)s
          )
        order by abs(extract(epoch from n.published_at - %(at)s))
        """,
        {
            "at": n["published_at"],
            "window": MERGE_WINDOW,
            "trust": n["trust"],
            "source": source_id,
        },
    )
    for notice_id, title in cur.fetchall():
        if title_key(title) == key:
            return notice_id
    return None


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
            "(title, body, published_at, category, trust, original_url, attachment_url, content_hash) "
            "values (%(title)s, %(body)s, %(published_at)s, %(category)s, %(trust)s, "
            "%(original_url)s, %(attachment_url)s, %(content_hash)s) "
            "on conflict (content_hash) do nothing returning id",
            n,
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
    """Apply an edit. Only the source that created a notice may change its text."""
    cur.execute(
        """
        update public.notices target
        set title = %(title)s, body = %(body)s, category = %(category)s,
            content_hash = %(content_hash)s
        from public.notice_sources ns
        where ns.notice_id = target.id
          and ns.source_id = %(source)s and ns.external_id = %(external_id)s
          and target.created_by is null
          and target.original_url is not distinct from ns.url
          and target.content_hash <> %(content_hash)s
        """,
        {**n, "source": source_id},
    )
    return cur.rowcount > 0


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
