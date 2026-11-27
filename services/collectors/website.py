"""Website collector (FR-NTC-01): reads new notices from websites an admin added.

    uv run website.py                 one run of every listing
    uv run website.py --loop          each listing when due, until stopped, and the tests
                                      admins ask for (all set on the admin's Sources page)
    uv run website.py --from-dir DIR  load pages saved earlier, with no network
    uv run website.py --backfill      one run of every listing through all its pages

The listings are rows in public.sources (Batch 24): an admin adds them after a test, and
sets how often, the wait between requests (2 s least) and pages per run (10 most). Three
readers (Batch 24b): the university's listing layout, built in ('mu'); any site's listing
read with CSS selectors an admin wrote ('selectors'); an RSS or Atom feed ('feed').

Public pages only. Every request and every redirect goes only to an address that resolves
to public addresses (see fetch), and robots.txt is read at the start of every run. Safe to
repeat: a page already stored is never fetched again. DIR is a folder of saved pages with an
index.jsonl, used after a database reset to restore the notices. --backfill does not stop at
a page of known notices, for when a new kind is collected (class routines, Batch 20) whose
older pages sit behind notices already stored.

NOTE: a notice edited on the site after collection is not picked up, because known
pages are skipped. The daily page check (T4.5) is the place for that.
"""

import argparse
import html
import http.client
import ipaddress
import json
import pyexpat
import re
import socket
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.robotparser
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

import psycopg
import psycopg.types.json
import soupsieve
from bs4 import BeautifulSoup

from notices import (
    LISTINGS,
    MAX_BODY,
    MAX_TITLE,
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
# The one layout the built-in reader knows; the database gives it no other address
LISTING_RE = re.compile(r"^https://metrouni\.edu\.bd/sites/[a-z0-9_-]+/announcement$")
USER_AGENT = "Mozilla/5.0 (compatible; AskMU-collector/1.0)"
DELAY_SECONDS = 2
MAX_PAGE_BYTES = 5_000_000
MAX_REDIRECTS = 5
# The listing had 61 pages in November 2026; the run ends at the first empty page
BACKFILL_PAGES = 200
# Another site's listing or feed is read one page at a time, and a run saves at most this
# many new items, so a selector that matches every link on a page cannot start 300 requests
MAX_NEW_ITEMS = 30

LINK_RE = re.compile(r'href="(https://metrouni\.edu\.bd/sites/announcement/[^"]+)"')
# Notices, exam schedules and class routines; class routines are public and are the one
# topic chat could not answer, so they are collected too (Batch 20). A source keeps the
# kinds an admin ticked. Other announcement kinds (event invitations, press) are left out.
KINDS = ("notice_board", "exam_schedule", "class_routine")
KIND_RE = re.compile(
    r"/sites/announcement/.*/(notice_board|exam_schedule|class_routine)/"
)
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
DATE_FORMATS = (
    "%b %d, %Y",
    "%B %d, %Y",
    "%d %b %Y",
    "%d %B %Y",
    "%d %b, %Y",
    "%d %B, %Y",
    "%d/%m/%Y",
    "%d-%m-%Y",
    "%d.%m.%Y",
)

# A feed is untrusted XML. Expat 2.4.1 and later refuse the entity tricks (billion laughs,
# quadratic blowup) and ElementTree never fetches external entities (Python's XML docs).
assert pyexpat.version_info >= (2, 4, 1), "the feed reader needs Expat 2.4.1 or later"


# ---------------------------------------------------------------------------
# The address guard (Batch 24b). An admin can type any address, and the collector runs
# inside the server's network, next to the database and the model service. So before every
# request, and again at every redirect, the name is resolved and every address it gives must
# be public; the connection then goes to the address that was checked, so a name that
# resolves differently a moment later (DNS rebinding) cannot point it anywhere else.
# ---------------------------------------------------------------------------
class Refused(ValueError):
    """An address Ask MU will not read. `code` names the reason on the admin's test."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def public_ip(host: str) -> str:
    """The address to connect to, if every address the name resolves to is public."""
    try:
        found = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    except socket.gaierror as error:
        raise OSError(f"{host} does not resolve") from error
    ips = []
    for *_, sockaddr in found:
        ip = ipaddress.ip_address(sockaddr[0].split("%")[0])
        # ::ffff:127.0.0.1 is 127.0.0.1
        if ip.version == 6 and ip.ipv4_mapped:
            ip = ip.ipv4_mapped
        # Not global: loopback, private ranges, link-local (the cloud metadata address
        # 169.254.169.254), shared and reserved ranges, and the compose services' addresses
        if not ip.is_global or ip.is_multicast:
            raise Refused("ask_mu_test_private", f"{host} is not a public address")
        ips.append(ip)
    return str(ips[0])


TLS = ssl.create_default_context()


class PinnedConnection(http.client.HTTPSConnection):
    """HTTPS to an address already checked, with the certificate checked for the name."""

    def __init__(self, host, ip):
        super().__init__(host, timeout=30, context=TLS)
        self.ip = ip

    def connect(self):
        sock = socket.create_connection((self.ip, self.port), self.timeout)
        self.sock = TLS.wrap_socket(sock, server_hostname=self.host)


def fetch(url: str) -> str:
    """One page as text, at most MAX_PAGE_BYTES. https on port 443 only, every hop checked."""
    for _ in range(MAX_REDIRECTS + 1):
        parts = urllib.parse.urlsplit(url)
        if parts.scheme != "https":
            raise Refused("ask_mu_test_https", f"not https: {url}")
        if not parts.hostname or parts.port not in (None, 443) or parts.username:
            raise Refused("ask_mu_test_address", f"not a plain https address: {url}")
        connection = PinnedConnection(parts.hostname, public_ip(parts.hostname))
        try:
            path = urllib.parse.urlunsplit(("", "", parts.path or "/", parts.query, ""))
            connection.request("GET", path, headers={"User-Agent": USER_AGENT})
            response = connection.getresponse()
            location = response.getheader("Location")
            if response.status in (301, 302, 303, 307, 308) and location:
                url = urllib.parse.urljoin(url, location)
                continue
            if response.status >= 400:
                raise urllib.error.HTTPError(
                    url, response.status, response.reason, response.headers, None
                )
            body = response.read(MAX_PAGE_BYTES)
            charset = response.headers.get_content_charset() or "utf-8"
        finally:
            connection.close()
        try:
            return body.decode(charset, errors="replace")
        except LookupError:
            return body.decode("utf-8", errors="replace")
    raise Refused("ask_mu_test_redirects", f"more than {MAX_REDIRECTS} redirects")


def robots_allow(address, get=fetch) -> bool:
    parts = urllib.parse.urlsplit(address)
    robots = urllib.robotparser.RobotFileParser()
    try:
        robots.parse(get(f"{parts.scheme}://{parts.netloc}/robots.txt").splitlines())
    except urllib.error.HTTPError as error:
        # No robots.txt means no rules; a server error means do not read (RFC 9309)
        return error.code < 500
    return robots.can_fetch(USER_AGENT, address)


# ---------------------------------------------------------------------------
# Readers
# ---------------------------------------------------------------------------
def parse_date(s: str):
    s = s.strip()
    try:
        found = datetime.fromisoformat(s)
        return found if found.tzinfo else found.replace(tzinfo=timezone.utc)
    except ValueError:
        pass
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(s, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def parse_notice(url: str, page: str, source=None):
    """The university layout's notice page."""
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


def other_notice(url, title, published, body, source):
    """A notice from another site's page or feed. Never Official: the database keeps
    Official for metrouni.edu.bd."""
    config = source.get("config") or {}
    title = title[:MAX_TITLE]
    body = (body or "")[:MAX_BODY]
    return {
        "title": title,
        "body": body or None,
        "published_at": published,
        "category": categorize(title),
        "trust": config.get("trust") or "unverified",
        "department": config.get("department"),
        "external_id": url,
        "original_url": url,
        "attachment_url": None,
        "content_hash": content_hash(title, published, body),
    }


def selected_links(page, base, selector):
    """Notice links on a listing page: each element the selector finds, or the first link
    inside it, with its text. Same site only, since robots.txt and the wait are per site.
    """
    host = urllib.parse.urlsplit(base).hostname
    links = {}
    for element in BeautifulSoup(page, "html.parser").select(selector):
        anchor = element if element.name == "a" else element.find("a", href=True)
        href = anchor.get("href") if anchor else None
        if not href:
            continue
        url = urllib.parse.urljoin(base, href.strip()).split("#")[0]
        parts = urllib.parse.urlsplit(url)
        if parts.scheme == "https" and parts.hostname == host:
            links.setdefault(url, anchor.get_text(" ", strip=True))
    return links


def selected_date(soup, selector):
    element = soup.select_one(selector) if selector else None
    if element is None:
        return None
    # A <time datetime> or <meta content> says it exactly; otherwise the text
    for value in (
        element.get("datetime"),
        element.get("content"),
        element.get_text(" ", strip=True),
    ):
        if value and (found := parse_date(value)):
            return found
    return None


def selected_notice(url, page, source):
    selectors = source["config"]["selectors"]
    soup = BeautifulSoup(page, "html.parser")
    title_at = soup.select_one(selectors["title"])
    title = title_at.get_text(" ", strip=True) if title_at else ""
    if not title:
        return None
    body_at = soup.select_one(selectors["body"]) if selectors.get("body") else None
    body = body_at.get_text(" ", strip=True) if body_at else ""
    return other_notice(
        url, title, selected_date(soup, selectors.get("date")), body, source
    )


class NotFeed(ValueError):
    pass


def local(tag) -> str:
    return tag.rsplit("}", 1)[-1] if isinstance(tag, str) else ""


def feed_items(text, base):
    """Items of an RSS (1.0 or 2.0) or Atom feed, in the feed's order:
    (link, title, published, body). Items without an http(s) link are left out."""
    try:
        root = ET.fromstring(text)
    except ET.ParseError as error:
        raise NotFeed("not XML") from error
    if local(root.tag) not in ("rss", "RDF", "feed"):
        raise NotFeed(f"not RSS or Atom: <{local(root.tag)}>")
    items = []
    for element in root.iter():
        if local(element.tag) not in ("item", "entry"):
            continue
        fields = {}
        for child in element:
            fields.setdefault(local(child.tag), child)
        link = ""
        for child in element:
            if local(child.tag) == "link":
                # Atom: <link rel="alternate" href>; RSS: <link>text</link>
                if child.get("href") is None:
                    link = (child.text or "").strip()
                elif child.get("rel", "alternate") == "alternate":
                    link = child.get("href").strip()
                if link:
                    break
        if not link and "guid" in fields:
            link = (fields["guid"].text or "").strip()
        link = urllib.parse.urljoin(base, link)
        if not re.match(r"https?://", link, re.I):
            continue
        published = None
        for name in ("pubDate", "published", "updated", "date", "issued"):
            value = (fields[name].text or "").strip() if name in fields else ""
            if value:
                published = feed_date(value)
                break

        def text_of(*names):
            for name in names:
                if name in fields:
                    # Escaped HTML in RSS, or Atom's xhtml as elements: tags go either way
                    return strip_tags("".join(fields[name].itertext()))
            return ""

        title = text_of("title")
        if title:
            items.append(
                (
                    link,
                    title,
                    published,
                    text_of("encoded", "content", "description", "summary"),
                )
            )
    return items


def feed_date(value):
    try:
        found = parsedate_to_datetime(value)
    except (TypeError, ValueError):
        return parse_date(value)
    return found if found.tzinfo else found.replace(tzinfo=timezone.utc)


# ---------------------------------------------------------------------------
# A run
# ---------------------------------------------------------------------------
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


def save(conn, source, notice, counts):
    # Saved one at a time, so a failure later keeps what this run already got
    with conn.transaction():
        counts[save_notice(conn.cursor(), source["id"], notice)] += 1


def read_pages(conn, source, urls, parse, get, delay, counts) -> list:
    """Reads each new notice page, politely; returns the pages that could not be read."""
    unreadable = []
    for url in urls:
        time.sleep(delay)
        notice = parse(url, get(url), source)
        if notice is None:
            unreadable.append(url)
        else:
            save(conn, source, notice, counts)
    return unreadable


def collect(conn, source, get=fetch, delay=None, backfill=False) -> Counter:
    counts = Counter()
    unreadable = []
    reader = (source.get("config") or {}).get("reader", "mu")
    delay = source.get("delay", DELAY_SECONDS) if delay is None else delay
    if not robots_allow(source["url"], get):
        raise ValueError("robots.txt does not allow reading this page any more")

    if reader == "feed":
        items = feed_items(get(source["url"]), source["url"])
        new = set(unseen(conn, source["id"], [link for link, *_ in items]))
        for link, title, published, body in [i for i in items if i[0] in new][
            :MAX_NEW_ITEMS
        ]:
            save(
                conn, source, other_notice(link, title, published, body, source), counts
            )
        return counts

    if reader == "selectors":
        links = selected_links(
            get(source["url"]), source["url"], source["config"]["selectors"]["link"]
        )
        # As with the university layout: no links at all is a redesign, not a quiet day
        if not links:
            raise ValueError(
                "no links with the link selector, the site layout may have changed"
            )
        new = unseen(conn, source["id"], list(links))[:MAX_NEW_ITEMS]
        unreadable = read_pages(conn, source, new, selected_notice, get, delay, counts)
        if unreadable:
            raise ValueError(f"{len(unreadable)} pages had no title: {unreadable[0]}")
        return counts

    kinds = kinds_of(source)
    pages = BACKFILL_PAGES if backfill else source.get("pages", 10)
    for number in range(1, pages + 1):
        time.sleep(delay)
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

        unreadable += read_pages(conn, source, new, parse_notice, get, delay, counts)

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
# Test before Save (Batch 24): robots.txt, then the address once (and, for selectors, the
# first notice page once), and say what a run would collect. Nothing is saved.
# ---------------------------------------------------------------------------
def preview_mu(page):
    items = []
    for date, url, title in CARD_ITEM_RE.findall(page):
        m = KIND_RE.search(html.unescape(url))
        if m:
            published = parse_date(date)
            items.append(
                [
                    strip_tags(title),
                    published and published.date().isoformat(),
                    m.group(1),
                ]
            )
    if not items:
        return None, "ask_mu_test_no_links"
    found = Counter(kind for _, _, kind in items)
    return {
        "found": len(items),
        "kinds": {kind: found[kind] for kind in KINDS},
        "rows": items[:5],
    }, None


def preview_feed(text, address):
    items = feed_items(text, address)
    if not items:
        return None, "ask_mu_test_feed_empty"
    rows = [
        [title, published and published.date().isoformat(), None]
        for _, title, published, _ in items[:5]
    ]
    return {"found": len(items), "rows": rows}, None


def preview_selectors(page, address, selectors, get):
    links = selected_links(page, address, selectors["link"])
    if not links:
        return None, "ask_mu_test_no_items"
    first = next(iter(links))
    time.sleep(DELAY_SECONDS)
    notice = selected_notice(first, get(first), {"config": {"selectors": selectors}})
    if notice is None:
        return {"url": first}, "ask_mu_test_no_title"
    rows = [
        [
            notice["title"],
            notice["published_at"] and notice["published_at"].date().isoformat(),
            None,
        ]
    ]
    rows += [[text or url, None, None] for url, text in list(links.items())[1:5]]
    return {
        "found": len(links),
        "rows": rows,
        "excerpt": (notice["body"] or "")[:200] or None,
        "requests": 2,
    }, None


def run_test(address, reader="mu", selectors=None, get=fetch):
    """Returns (state, result, error code) for an admin's test of an address."""
    if reader == "mu" and not LISTING_RE.match(address):
        return "failed", None, "ask_mu_test_layout"
    if reader == "selectors" and not (selectors or {}).get("link"):
        return "failed", None, "ask_mu_test_need_selectors"
    started = time.monotonic()
    try:
        if not robots_allow(address, get):
            return "failed", None, "ask_mu_test_robots"
        time.sleep(DELAY_SECONDS)
        if reader == "mu":
            result, error = preview_mu(get(f"{address}?page=1"))
        elif reader == "feed":
            result, error = preview_feed(get(address), address)
        else:
            result, error = preview_selectors(get(address), address, selectors, get)
    except Refused as error:
        return "failed", None, error.code
    except urllib.error.HTTPError as error:
        return "failed", {"status": error.code}, "ask_mu_test_status"
    except NotFeed:
        return "failed", None, "ask_mu_test_not_feed"
    except soupsieve.SelectorSyntaxError:
        return "failed", None, "ask_mu_test_selectors"
    except (OSError, ValueError):
        return "failed", None, "ask_mu_test_unreachable"
    if error:
        return "failed", result, error
    return "ok", {**result, "seconds": round(time.monotonic() - started, 1)}, None


def run_tests(conn, get=fetch):
    """Every test of a website an admin has asked for, oldest first."""
    while True:
        row = conn.execute(
            "update public.source_tests set started_at = now() where id = ("
            "select id from public.source_tests where kind = 'website' and started_at is null "
            "and requested_at > now() - interval '2 minutes' "
            "order by requested_at limit 1 for update skip locked) "
            "returning id, address, reader, selectors"
        ).fetchone()
        if row is None:
            return
        state, result, error = run_test(row[1], row[2] or "mu", row[3], get)
        conn.execute(
            "update public.source_tests set finished_at = now(), state = %s, result = %s, "
            "error = %s where id = %s",
            (
                state,
                psycopg.types.json.Jsonb(result) if result else None,
                error,
                row[0],
            ),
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
        if row["status"] != 200 or not KIND_RE.search(row["url"]) or row["url"] in seen:
            continue
        seen.add(row["url"])
        page = (folder / "pages" / row["file"]).read_text(
            encoding="utf-8", errors="replace"
        )
        notice = parse_notice(row["url"], page, source)
        if notice:
            save(conn, source, notice, counts)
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
                [
                    run_once(conn, source, backfill=args.backfill)
                    for source in listings(conn)
                ]
            )
    except psycopg.Error as error:
        print(f"website failed: {error}", file=sys.stderr)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
