"""Website collector (FR-NTC-01): reads new notices from the university website.

    uv run website.py                 one run of every listing
    uv run website.py --loop          each listing when due, until stopped, and the tests
                                      admins ask for (all set on the admin's Sources page)
    uv run website.py --from-dir DIR  load pages saved earlier, with no network
    uv run website.py --backfill      one run of every listing through all its pages

The listings are rows in public.sources (Batch 24): an admin adds them after a test, and
sets the notice kinds, how often, the wait between requests (2 s least) and pages per run
(10 most). Public pages only. Safe to repeat: a page already stored is never fetched again. DIR is a folder of saved pages with an index.jsonl, used after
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
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import psycopg
import psycopg.types.json

from notices import (
    LISTINGS,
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

# The listing the saved pages came from (--from-dir); live listings are database rows
LIST_URL = "https://metrouni.edu.bd/sites/university/announcement"
# The one layout this reader knows; the database refuses a listing anywhere else (24a)
LISTING_RE = re.compile(r"^https://metrouni\.edu\.bd/sites/[a-z0-9_-]+/announcement$")
USER_AGENT = "Mozilla/5.0 (compatible; AskMU-collector/1.0)"
DELAY_SECONDS = 2
MAX_PAGE_BYTES = 5_000_000
# The listing had 61 pages in November 2026; the run ends at the first empty page
BACKFILL_PAGES = 200

LINK_RE = re.compile(r'href="(https://metrouni\.edu\.bd/sites/announcement/[^"]+)"')
# Notices, exam schedules and class routines; class routines are public and are the one
# topic chat could not answer, so they are collected too (Batch 20). A source keeps the
# kinds an admin ticked. Other announcement kinds (event invitations, press) are left out.
KINDS = ("notice_board", "exam_schedule", "class_routine")
KIND_RE = re.compile(r"/sites/announcement/.*/(notice_board|exam_schedule|class_routine)/")
# One card on a listing page: date, title and link (for the test's preview)
CARD_ITEM_RE = re.compile(
    r'announcement-date">.*?</svg>\s*([^<]+?)\s*</div>.*?announcement-title">\s*'
    r'<a href="([^"]+)">\s*(.*?)\s*</a>',
    re.S,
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


def parse_notice(url: str, page: str, source=None):
    config = (source or {}).get("config") or {}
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
        "trust": config.get("trust", "official"),
        "department": config.get("department"),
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


def kinds_of(source):
    return tuple((source.get("config") or {}).get("kinds") or KINDS)


def collect(conn, source, get=fetch, delay=None, backfill=False) -> Counter:
    counts = Counter()
    unreadable = []
    kinds = kinds_of(source)
    delay = source.get("delay", DELAY_SECONDS) if delay is None else delay
    pages = BACKFILL_PAGES if backfill else source.get("pages", 10)
    for number in range(1, pages + 1):
        links = LINK_RE.findall(get(f"{source['url']}?page={number}"))
        # A page with no links at all is a redesign, not a quiet day. Ending the run
        # as a success here would hide that every new notice is being missed.
        if not links:
            if number == 1:
                raise ValueError(
                    "no announcement links, the site layout may have changed"
                )
            break

        urls = list(
            dict.fromkeys(
                html.unescape(u)
                for u in links
                if (m := KIND_RE.search(u)) and m.group(1) in kinds
            )
        )
        new = unseen(conn, source["id"], urls)
        # Newest first, so a page of known notices means the rest are known too.
        # A page of only other announcement kinds says nothing, so the search goes on.
        if urls and not new and not backfill:
            break

        for url in new:
            time.sleep(delay)
            notice = parse_notice(url, get(url), source)
            if notice is None:
                unreadable.append(url)
                continue
            # Saved one at a time, so a failure later keeps what this run already got
            with conn.transaction():
                counts[save_notice(conn.cursor(), source["id"], notice)] += 1
        time.sleep(delay)

    if unreadable:
        raise ValueError(f"{len(unreadable)} pages could not be read: {unreadable[0]}")
    return counts


def listings(conn):
    """Every listing an admin has not archived, for a one-off run or a backfill."""
    rows = conn.execute(
        "select id, name, url, config, delay_seconds, pages_per_run from public.sources "
        f"where {LISTINGS} and archived_at is null and is_active order by name"
    ).fetchall()
    keys = ("id", "name", "url", "config", "delay", "pages")
    return [dict(zip(keys, row)) for row in rows]


def run_once(conn, source, get=fetch, delay=None, backfill=False) -> bool:
    try:
        counts = collect(conn, source, get, delay, backfill)
    except Exception as error:
        mark_failure(conn, [source["id"]], error)
        print(f"website failed: {source['name']}: {error}", file=sys.stderr)
        return False
    mark_success(conn, [source["id"]])
    print(f"website ok: {source['name']}: {dict(counts)}")
    return True


# ---------------------------------------------------------------------------
# Test before Save (Batch 24): read the first listing page once and say what a run would
# collect. One request, plus robots.txt; nothing is saved.
# ---------------------------------------------------------------------------
def robots_allow(address, get=fetch) -> bool:
    parts = urllib.parse.urlsplit(address)
    robots = urllib.robotparser.RobotFileParser()
    try:
        robots.parse(get(f"{parts.scheme}://{parts.netloc}/robots.txt").splitlines())
    except urllib.error.HTTPError as error:
        # No robots.txt means no rules; a server error means do not read (RFC 9309)
        return error.code < 500
    return robots.can_fetch(USER_AGENT, address)


def test_listing(address, get=fetch):
    """Returns (state, result, error code) for an admin's test of a listing address."""
    if not LISTING_RE.match(address):
        return "failed", None, "ask_mu_test_layout"
    started = time.monotonic()
    try:
        if not robots_allow(address, get):
            return "failed", None, "ask_mu_test_robots"
        time.sleep(DELAY_SECONDS)
        page = get(f"{address}?page=1")
    except urllib.error.HTTPError as error:
        return "failed", {"status": error.code}, "ask_mu_test_status"
    except (OSError, ValueError):
        return "failed", None, "ask_mu_test_unreachable"
    items = []
    for date, url, title in CARD_ITEM_RE.findall(page):
        m = KIND_RE.search(html.unescape(url))
        if m:
            published = parse_date(date)
            items.append([strip_tags(title), published and published.date().isoformat(), m.group(1)])
    if not items:
        return "failed", None, "ask_mu_test_no_links"
    found = Counter(kind for _, _, kind in items)
    return "ok", {
        "found": len(items),
        "kinds": {kind: found[kind] for kind in KINDS},
        "rows": items[:5],
        "seconds": round(time.monotonic() - started, 1),
    }, None


def run_tests(conn, get=fetch):
    """Every test of a website an admin has asked for, oldest first."""
    while True:
        row = conn.execute(
            "update public.source_tests set started_at = now() where id = ("
            "select id from public.source_tests where kind = 'website' and started_at is null "
            "and requested_at > now() - interval '2 minutes' "
            "order by requested_at limit 1 for update skip locked) returning id, address"
        ).fetchone()
        if row is None:
            return
        state, result, error = test_listing(row[1], get)
        conn.execute(
            "update public.source_tests set finished_at = now(), state = %s, result = %s, "
            "error = %s where id = %s",
            (state, psycopg.types.json.Jsonb(result) if result else None, error, row[0]),
        )
        print(f"website test: {row[1]}: {error or state}")


def load_saved_pages(conn, folder: Path) -> Counter:
    row = conn.execute(
        "select id, config from public.sources where kind = 'website' and url = %s",
        (LIST_URL,),
    ).fetchone()
    if row is None:
        raise SystemExit(f"no source reads {LIST_URL}, add it on the Sources page")
    source = {"id": row[0], "config": row[1]}
    counts = Counter()
    seen = set()
    for line in (folder / "index.jsonl").open(encoding="utf-8"):
        row = json.loads(line)
        if (
            row["status"] != 200
            or not KIND_RE.search(row["url"])
            or row["url"] in seen
        ):
            continue
        seen.add(row["url"])
        page = (folder / "pages" / row["file"]).read_text(
            encoding="utf-8", errors="replace"
        )
        notice = parse_notice(row["url"], page, source)
        if notice:
            with conn.transaction():
                counts[save_notice(conn.cursor(), source["id"], notice)] += 1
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
        run_when_due(LISTINGS, run_once, also=run_tests)

    ok = False
    try:
        with connect() as conn:
            ok = all(
                [run_once(conn, source, backfill=args.backfill) for source in listings(conn)]
            )
    except psycopg.Error as error:
        print(f"website failed: {error}", file=sys.stderr)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
