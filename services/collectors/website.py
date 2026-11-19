"""Website collector (FR-NTC-01): reads new notices from the university website.

    uv run website.py                 one run
    uv run website.py --loop          when due, until stopped (how often: the admin's Sources page)
    uv run website.py --from-dir DIR  load pages saved earlier, with no network
    uv run website.py --backfill      one run through every listing page

Public pages only, one request every 2 seconds. Safe to repeat: a page already stored
is never fetched again. DIR is a folder of saved pages with an index.jsonl, used after
a database reset to restore the notices. --backfill does not stop at a page of known
notices, for when a new kind is collected (class routines, Batch 20) whose older pages
sit behind notices already stored.

NOTE: a notice edited on the site after collection is not picked up, because known
pages are skipped. The daily page check (T4.5) is the place for that.
"""

import argparse
import html
import json
import re
import sys
import time
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import psycopg

from notices import (
    MAX_BODY,
    categorize,
    connect,
    content_hash,
    mark_failure,
    mark_success,
    reclassify,
    run_when_due,
    save_notice,
    strip_tags,
)

SOURCE_NAME = "MU Website Notices"
LIST_URL = "https://metrouni.edu.bd/sites/university/announcement"
USER_AGENT = "Mozilla/5.0 (compatible; AskMU-collector/1.0)"
DELAY_SECONDS = 2
MAX_PAGE_BYTES = 5_000_000
# Ten listing pages hold about 100 items, far more than a few days of notices
MAX_LIST_PAGES = 10
# The listing had 61 pages in November 2026; the run ends at the first empty page
BACKFILL_PAGES = 200

LINK_RE = re.compile(r'href="(https://metrouni\.edu\.bd/sites/announcement/[^"]+)"')
# Notices, exam schedules and class routines; class routines are public and are the one
# topic chat could not answer, so they are collected too (Batch 20). Other announcement
# kinds (event invitations, press) are left out.
NOTICE_URL_RE = re.compile(
    r"/sites/announcement/.*/(notice_board|exam_schedule|class_routine)/"
)
TITLE_RE = re.compile(r'<h2 class="display-6[^"]*">(.*?)</h2>', re.S)
CARD_RE = re.compile(
    r'info-card-label">([^<]+)</span>\s*<span class="info-card-value">([^<]*)</span>'
)
UPLOAD_RE = re.compile(r'href="(https://metrouni\.edu\.bd/uploads/[^"]+)"')
BODY_RE = re.compile(
    r"announcement-info-grid.*?</div>\s*</div>\s*</div>(.*?)"
    r"(?:<footer|<section class=\"related|announcement-share)",
    re.S,
)


def parse_date(s: str):
    s = s.strip()
    for fmt in ("%b %d, %Y", "%B %d, %Y", "%d %b %Y", "%d %B %Y"):
        try:
            return datetime.strptime(s, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def parse_notice(url: str, page: str):
    m = TITLE_RE.search(page)
    if not m:
        return None
    title = strip_tags(m.group(1))
    if not title:
        return None
    cards = {k.strip(): v.strip() for k, v in CARD_RE.findall(page)}
    published = parse_date(cards.get("Posted On", ""))
    uploads = UPLOAD_RE.findall(page)
    bm = BODY_RE.search(page)
    body = strip_tags(bm.group(1))[:MAX_BODY] if bm else ""
    return {
        "title": title,
        "body": body or None,
        "published_at": published,
        "category": categorize(title, cards.get("Category", "")),
        "trust": "official",
        "external_id": url,
        "original_url": url,
        "attachment_url": uploads[0] if uploads else None,
        "content_hash": content_hash(title, published, body),
    }


def fetch(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read(MAX_PAGE_BYTES).decode("utf-8", errors="replace")


def unseen(conn, source_id, urls):
    rows = conn.execute(
        "select external_id from public.notice_sources "
        "where source_id = %s and external_id = any(%s)",
        (source_id, urls),
    ).fetchall()
    known = {row[0] for row in rows}
    return [url for url in urls if url not in known]


def collect(conn, source_id, get=fetch, delay=DELAY_SECONDS, backfill=False) -> Counter:
    counts = Counter()
    unreadable = []
    pages = BACKFILL_PAGES if backfill else MAX_LIST_PAGES
    for number in range(1, pages + 1):
        links = LINK_RE.findall(get(f"{LIST_URL}?page={number}"))
        # A page with no links at all is a redesign, not a quiet day. Ending the run
        # as a success here would hide that every new notice is being missed.
        if not links:
            if number == 1:
                raise ValueError(
                    "no announcement links, the site layout may have changed"
                )
            break

        urls = list(
            dict.fromkeys(html.unescape(u) for u in links if NOTICE_URL_RE.search(u))
        )
        new = unseen(conn, source_id, urls)
        # Newest first, so a page of known notices means the rest are known too.
        # A page of only other announcement kinds says nothing, so the search goes on.
        if urls and not new and not backfill:
            break

        for url in new:
            time.sleep(delay)
            notice = parse_notice(url, get(url))
            if notice is None:
                unreadable.append(url)
                continue
            # Saved one at a time, so a failure later keeps what this run already got
            with conn.transaction():
                counts[save_notice(conn.cursor(), source_id, notice)] += 1
        time.sleep(delay)

    if unreadable:
        raise ValueError(f"{len(unreadable)} pages could not be read: {unreadable[0]}")
    return counts


def source_id(conn):
    row = conn.execute(
        "select id from public.sources where kind = 'website' and name = %s",
        (SOURCE_NAME,),
    ).fetchone()
    if row is None:
        raise SystemExit(f"source {SOURCE_NAME!r} is missing, apply the migrations")
    return row[0]


def run_once(conn, get=fetch, delay=DELAY_SECONDS, backfill=False) -> bool:
    source = source_id(conn)
    try:
        counts = collect(conn, source, get, delay, backfill)
    except Exception as error:
        mark_failure(conn, [source], error)
        print(f"website failed: {error}", file=sys.stderr)
        return False
    mark_success(conn, [source])
    print(f"website ok: {dict(counts)}")
    return True


def load_saved_pages(conn, folder: Path) -> Counter:
    source = source_id(conn)
    counts = Counter()
    seen = set()
    for line in (folder / "index.jsonl").open(encoding="utf-8"):
        row = json.loads(line)
        if (
            row["status"] != 200
            or not NOTICE_URL_RE.search(row["url"])
            or row["url"] in seen
        ):
            continue
        seen.add(row["url"])
        page = (folder / "pages" / row["file"]).read_text(
            encoding="utf-8", errors="replace"
        )
        notice = parse_notice(row["url"], page)
        if notice:
            with conn.transaction():
                counts[save_notice(conn.cursor(), source, notice)] += 1
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--loop", action="store_true", help="run when due or asked, until stopped"
    )
    parser.add_argument("--from-dir", type=Path, help="load saved pages instead")
    parser.add_argument(
        "--reclassify", action="store_true", help="read saved notices with the model"
    )
    parser.add_argument(
        "--backfill", action="store_true", help="read every listing page once"
    )
    args = parser.parse_args()

    if args.reclassify:
        with connect() as conn:
            print(dict(reclassify(conn)))
        return

    if args.from_dir:
        with connect() as conn:
            print(dict(load_saved_pages(conn, args.from_dir)))
        return

    if args.loop:
        run_when_due(SOURCE_NAME, run_once)

    ok = False
    try:
        with connect() as conn:
            ok = run_once(conn, backfill=args.backfill)
    except psycopg.Error as error:
        print(f"website failed: {error}", file=sys.stderr)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
