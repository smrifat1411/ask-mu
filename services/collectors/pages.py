"""Daily page check (FR-KNW-04, T4.5): flags content whose source page changed.

    uv run pages.py                 one run
    uv run pages.py --loop          when due, until stopped (once a day, or Fetch now)
    uv run pages.py --from-dir DIR  first hashes from pages saved earlier, with no network

Public pages only, one request every 2 seconds. The first check of a row stores its hash
and flags nothing, and so does a failed fetch. DIR holds saved pages with an index.jsonl:
hashing the copy the content was written from means a change made since then is caught.

The daily run also deletes chat logs older than 1 year (NFR-PRV-03).
"""

import argparse
import hashlib
import http.client
import sys
import time
from collections import Counter
from pathlib import Path

import psycopg

from check_content import load_pages, page_text
from notices import PAGE_CHECK, connect, mark_failure, mark_success, run_when_due
from website import DELAY_SECONDS, fetch

# The shortest real page has 52 characters. Less than this is an error page or a redesign,
# and either one would otherwise look like every page changing at once.
MIN_TEXT = 40


def main_text(page: str):
    """The page's own text, or None when it cannot be found.

    The site header carries a list of recent events, so the raw page changes whenever one
    is added. The last <main> is the content column: the first one also holds the sidebar.
    """
    start = page.rfind("<main")
    end = page.find("</main>", start)
    if start < 0 or end < 0:
        return None
    text = " ".join(page_text(page[start:end]).split())
    return text if len(text) >= MIN_TEXT else None


def page_hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def source_urls(conn):
    rows = conn.execute(
        # A rejected row never answers, so its page may be gone (a teacher who left)
        "select distinct source_url from public.content "
        "where source_url is not null and rejected_at is null "
        "and key not like 'upload-%' order by source_url"
    ).fetchall()
    return [row[0] for row in rows]


def record_check(conn, url, new_hash) -> int:
    """Store a checked hash. Returns how many rows it flagged.

    A null source_hash fails the comparison, so a first check flags nothing.
    """
    with conn.transaction():
        flagged = conn.execute(
            "update public.content set needs_review = true, source_changed_at = now() "
            "where source_url = %s and source_hash <> %s",
            (url, new_hash),
        ).rowcount
        conn.execute(
            "update public.content set source_hash = %s, source_checked_at = now() "
            "where source_url = %s",
            (new_hash, url),
        )
    return flagged


def check_pages(conn, get=fetch, delay=DELAY_SECONDS):
    counts = Counter()
    failed = []
    for url in source_urls(conn):
        time.sleep(delay)
        try:
            text = main_text(get(url))
        except (OSError, http.client.HTTPException):
            text = None
        if text is None:
            failed.append(url)
            continue
        counts["checked"] += 1
        counts["flagged"] += record_check(conn, url, page_hash(text))
    return counts, failed


def source_id(conn):
    # Found by its flag, since an admin may rename it (Batch 24)
    row = conn.execute(f"select id from public.sources where {PAGE_CHECK}").fetchone()
    if row is None:
        raise SystemExit("the page check source is missing, apply the migrations")
    return row[0]


def run_once(conn, get=fetch, delay=DELAY_SECONDS) -> bool:
    source = source_id(conn)
    try:
        # First, because the site being down must not keep logs past their year
        purged = conn.execute("select public.ask_mu_purge_chat_logs()").fetchone()[0]
        counts, failed = check_pages(conn, get, delay)
        if failed:
            raise ValueError(f"{len(failed)} pages could not be read: {failed[0]}")
    except Exception as error:
        mark_failure(conn, [source], error)
        print(f"pages failed: {error}", file=sys.stderr)
        return False
    mark_success(conn, [source])
    print(f"pages ok: {dict(counts)}, chat logs purged: {purged}")
    return True


def load_saved_pages(conn, folder: Path) -> Counter:
    """First hashes only. An old copy says nothing about today, so it never flags a row."""
    pages = load_pages(folder)
    counts = Counter()
    for url in source_urls(conn):
        text = main_text(pages.get(url, ""))
        if text is None:
            counts["no saved page"] += 1
            continue
        counts["stored"] += conn.execute(
            "update public.content set source_hash = %s "
            "where source_url = %s and source_hash is null",
            (page_hash(text), url),
        ).rowcount
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--loop", action="store_true", help="run when due or asked, until stopped"
    )
    parser.add_argument("--from-dir", type=Path, help="hash saved pages instead")
    args = parser.parse_args()

    if args.from_dir:
        with connect() as conn:
            print(dict(load_saved_pages(conn, args.from_dir)))
        return

    if args.loop:
        run_when_due(PAGE_CHECK, lambda conn, source: run_once(conn))

    ok = False
    try:
        with connect() as conn:
            ok = run_once(conn)
    except psycopg.Error as error:
        print(f"pages failed: {error}", file=sys.stderr)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
