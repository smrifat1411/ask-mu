"""Run with the local database up: uv run python -m unittest

The database tests use the real schema as the real collector role, and roll back.
CI runs without a database, so there (CI set, DATABASE_URL not) they skip; on the
laptop they always run and fail loudly if the database is down.
"""

import contextlib
import hashlib
import http.client
import io
import os
import unicodedata
import unittest
import urllib.error
from datetime import datetime, timedelta, timezone
from unittest import mock

import psycopg

import notices
import telegram
import website
from notices import content_hash, save_notice, strip_tags, title_key, update_notice

T0 = datetime(2026, 11, 5, 6, 0, tzinfo=timezone.utc)
TITLE = "Collector test: class suspension on the fifth"
SITE = "https://metrouni.edu.bd/sites/announcement/university/announcement"
LIST = website.LIST_URL


def item(title=TITLE, external_id="post-1", trust="official", published=T0, body=None):
    return {
        "title": title,
        "body": body,
        "published_at": published,
        "category": "general",
        "trust": trust,
        "external_id": external_id,
        "original_url": f"https://example.com/{external_id}",
        "attachment_url": None,
        "content_hash": content_hash(title + external_id, published, body),
    }


def link(url):
    return f'<a href="{url}">x</a>'


def detail(title):
    return (
        f'<h2 class="display-6 fw-bold">{title}</h2>'
        '<span class="info-card-label">Posted On</span>'
        '<span class="info-card-value">Nov 05, 2026</span>'
    )


class FakeSite:
    def __init__(self, pages):
        self.pages = pages
        self.requests = []

    def __call__(self, url):
        self.requests.append(url)
        page = self.pages.get(url, "")
        if isinstance(page, Exception):
            raise page
        return page


def card(url, title, date="Nov 02, 2026"):
    return (
        '<article class="announcement-item"><div class="announcement-date">'
        f"<svg></svg> {date} </div>"
        f'<h2 class="announcement-title"> <a href="{url}"> {title} </a> </h2></article>'
    )


class ListingTest(unittest.TestCase):
    """Batch 24: Test before Save reads the first listing page once."""

    def setUp(self):
        self.enterContext(mock.patch("website.time.sleep"))

    def test_it_reports_what_a_run_would_collect(self):
        site = FakeSite(
            {
                f"{LIST}?page=1": card(f"{SITE}/notice_board/a", "Holiday on Friday")
                + card(f"{SITE}/class_routine/b", "CSE Routine", "Oct 11, 2026")
                + card(f"{SITE}/event/c", "An invitation"),
            }
        )
        state, result, error = website.test_listing(LIST, site)
        self.assertEqual((state, error), ("ok", None))
        self.assertEqual(result["found"], 2)
        self.assertEqual(
            result["kinds"], {"notice_board": 1, "exam_schedule": 0, "class_routine": 1}
        )
        self.assertEqual(result["rows"][1], ["CSE Routine", "2026-10-11", "class_routine"])
        self.assertEqual(
            site.requests,
            ["https://metrouni.edu.bd/robots.txt", f"{LIST}?page=1"],
            "robots.txt and one listing page, nothing else",
        )

    def test_another_layout_is_refused_before_any_request(self):
        site = FakeSite({})
        for address in ("https://example.org/notices", "https://metrouni.edu.bd/about"):
            self.assertEqual(website.test_listing(address, site)[2], "ask_mu_test_layout")
        self.assertEqual(site.requests, [])

    def test_robots_txt_is_obeyed(self):
        site = FakeSite({"https://metrouni.edu.bd/robots.txt": "User-agent: *\nDisallow: /sites/"})
        self.assertEqual(website.test_listing(LIST, site)[2], "ask_mu_test_robots")
        self.assertNotIn(f"{LIST}?page=1", site.requests)

    def test_a_missing_page_and_a_page_with_no_notices_fail(self):
        missing = urllib.error.HTTPError(LIST, 404, "Not Found", {}, None)
        state, result, error = website.test_listing(LIST, FakeSite({f"{LIST}?page=1": missing}))
        self.assertEqual((state, result, error), ("failed", {"status": 404}, "ask_mu_test_status"))
        empty = FakeSite({f"{LIST}?page=1": "<html>New design</html>"})
        self.assertEqual(website.test_listing(LIST, empty)[2], "ask_mu_test_no_links")


class TextRules(unittest.TestCase):
    def test_hash_scheme_matches_the_stored_notices(self):
        expected = hashlib.sha256(b"Title|2026-11-05|Body text").hexdigest()
        self.assertEqual(content_hash("Title", T0, "Body text"), expected)

    def test_hash_ignores_line_breaks(self):
        self.assertEqual(
            content_hash("Title", T0, "one\ntwo"), content_hash("Title", T0, "one two")
        )

    def test_hash_uses_the_day_in_dhaka(self):
        late_evening_utc = datetime(2026, 11, 4, 19, 0, tzinfo=timezone.utc)
        self.assertEqual(
            content_hash("T", late_evening_utc, None), content_hash("T", T0, None)
        )

    def test_entities_become_text(self):
        self.assertEqual(strip_tags("<p>A&nbsp;&amp;&nbsp;B</p>"), "A & B")

    def test_title_key_ignores_case_and_punctuation(self):
        self.assertEqual(
            title_key("Class  Suspension: Nov-5!"), title_key("class suspension nov 5")
        )

    def test_title_key_keeps_bangla_vowel_signs(self):
        self.assertNotEqual(title_key("পরীক্ষা"), title_key("পরক্ষ"))

    def test_title_key_treats_both_bangla_encodings_as_one(self):
        composed = "ছুটি ঘোষণা য়"
        self.assertEqual(
            title_key(composed), title_key(unicodedata.normalize("NFD", composed))
        )


class TelegramPosts(unittest.TestCase):
    source = {"name": "MU Channel", "config": {"trust": "official"}}

    def post(self, **fields):
        chat = {"id": -100, "username": "mu_channel"}
        return {"message_id": 7, "date": int(T0.timestamp()), "chat": chat, **fields}

    def parse(self, **fields):
        return telegram.parse_post(self.post(**fields), self.source)

    def test_first_line_is_the_title_and_line_breaks_stay(self):
        n = self.parse(text="Exam routine\n\nRoom 301\nRoom 302")
        self.assertEqual(n["title"], "Exam routine")
        self.assertEqual(n["body"], "Room 301\nRoom 302")
        self.assertEqual(n["category"], "exam")
        self.assertEqual(n["original_url"], "https://t.me/mu_channel/7")

    def test_decoration_is_not_a_title(self):
        self.assertEqual(
            self.parse(text="📢📢📢\nClass cancelled")["title"], "Class cancelled"
        )

    def test_bangla_first_line_is_a_title(self):
        self.assertEqual(self.parse(text="ক্লাস বন্ধ\nআগামীকাল")["title"], "ক্লাস বন্ধ")

    def test_a_very_long_line_stays_whole_in_the_body(self):
        n = self.parse(text="x" * 400)
        self.assertEqual(len(n["title"]), notices.MAX_TITLE)
        self.assertEqual(len(n["body"]), 400)

    def test_caption_counts_as_text(self):
        n = self.parse(caption="Holiday notice", photo=[{}])
        self.assertEqual(n["title"], "Holiday notice")
        self.assertEqual(n["attachment_url"], n["original_url"])

    def test_a_file_with_no_text_is_named_after_the_file(self):
        n = self.parse(document={"file_name": "Exam Routine.pdf"})
        self.assertEqual(n["title"], "Exam Routine")

    def test_a_photo_with_no_text_still_gets_a_title(self):
        self.assertEqual(self.parse(photo=[{}])["title"], "New post in MU Channel")

    def test_private_channel_has_no_link(self):
        post = self.post(text="Notice text")
        del post["chat"]["username"]
        self.assertIsNone(telegram.parse_post(post, self.source)["original_url"])

    def test_things_that_are_not_notices(self):
        self.assertIsNone(self.parse(pinned_message={}))
        self.assertIsNone(self.parse(sticker={}))
        self.assertIsNone(self.parse(text="   "))

    def test_a_post_not_really_sent_yet(self):
        self.assertIsNone(
            telegram.parse_post({**self.post(text="x"), "message_id": 0}, self.source)
        )

    def test_an_album_is_one_notice(self):
        one = self.parse(
            media_group_id="55", photo=[{}], message_id=8, caption="Sports day"
        )
        two = self.parse(media_group_id="55", photo=[{}], message_id=9)
        self.assertEqual(one["external_id"], two["external_id"])

    def test_unknown_trust_is_never_official(self):
        post = self.post(text="Notice text")
        n = telegram.parse_post(post, {"name": "A channel", "config": {}})
        self.assertEqual(n["trust"], "unverified")


@unittest.skipIf(
    os.environ.get("CI") and not os.environ.get("DATABASE_URL"),
    "needs the database: CI runs without one",
)
class DatabaseTest(unittest.TestCase):
    def setUp(self):
        # No test may depend on a model service that happens to be running
        self.ask_model = self.enterContext(
            mock.patch("notices.ask_model", return_value=None)
        )
        self.conn = notices.connect()
        self.addCleanup(self.conn.close)
        self.enterContext(self.conn.transaction(force_rollback=True))
        self.cur = self.conn.cursor()
        self.a = self.add_source(
            "Collector test A", {"chat_id": "-1", "trust": "official"}
        )
        self.b = self.add_source("Collector test B", {"chat_id": "-2"})
        self.conn.execute("set local role ask_mu_collector")

    def add_source(self, name, config):
        return self.conn.execute(
            "insert into public.sources (kind, name, config) "
            "values ('telegram', %s, %s) returning id",
            (name, psycopg.types.json.Jsonb(config)),
        ).fetchone()[0]

    def scalar(self, sql, *params):
        return self.conn.execute(sql, params).fetchone()[0]

    def notice_count(self, title=TITLE):
        return self.scalar(
            "select count(*) from public.notices where title = %s", title
        )

    def links(self, title=TITLE):
        return self.scalar(
            "select count(*) from public.notice_sources ns "
            "join public.notices n on n.id = ns.notice_id where n.title = %s",
            title,
        )


class Duplicates(DatabaseTest):
    def test_repeating_a_post_changes_nothing(self):
        self.assertEqual(save_notice(self.cur, self.a, item()), "new")
        self.assertEqual(save_notice(self.cur, self.a, item()), "known")
        self.assertEqual((self.notice_count(), self.links()), (1, 1))

    def test_same_notice_in_two_sources_appears_once_and_lists_both(self):
        save_notice(self.cur, self.a, item())
        other = item(
            title=TITLE.upper() + "!",
            external_id="post-2",
            published=T0 + timedelta(days=2),
        )
        self.assertEqual(save_notice(self.cur, self.b, other), "merged")
        self.assertEqual((self.notice_count(), self.links()), (1, 2))

    def test_identical_content_merges_even_within_one_source(self):
        save_notice(self.cur, self.a, item())
        copy = {**item(external_id="post-2"), "content_hash": item()["content_hash"]}
        self.assertEqual(save_notice(self.cur, self.a, copy), "merged")
        self.assertEqual((self.notice_count(), self.links()), (1, 2))

    def test_one_source_repeating_a_title_means_two_notices(self):
        save_notice(self.cur, self.a, item())
        self.assertEqual(
            save_notice(self.cur, self.a, item(external_id="post-2")), "new"
        )
        self.assertEqual(self.notice_count(), 2)

    def test_a_short_title_never_merges(self):
        title = "Important Notice"
        save_notice(self.cur, self.a, item(title=title))
        self.assertEqual(
            save_notice(self.cur, self.b, item(title=title, external_id="2")), "new"
        )

    def test_the_same_title_a_month_later_is_a_new_notice(self):
        save_notice(self.cur, self.a, item())
        later = item(external_id="post-2", published=T0 + timedelta(days=30))
        self.assertEqual(save_notice(self.cur, self.b, later), "new")

    def test_an_undated_post_never_merges_on_title(self):
        save_notice(self.cur, self.a, item())
        undated = item(external_id="post-2", published=None)
        self.assertEqual(save_notice(self.cur, self.b, undated), "new")

    def test_an_official_post_never_joins_an_unverified_notice(self):
        save_notice(self.cur, self.b, item(trust="unverified"))
        official = item(external_id="post-2", trust="official")
        self.assertEqual(save_notice(self.cur, self.a, official), "new")

    def test_an_unverified_post_may_join_an_official_notice(self):
        save_notice(self.cur, self.a, item())
        unverified = item(external_id="post-2", trust="unverified")
        self.assertEqual(save_notice(self.cur, self.b, unverified), "merged")


class Website(DatabaseTest):
    def site(self, *titles, extra=None):
        urls = [f"{SITE}/notice_board/collector-test-{i}" for i in range(len(titles))]
        pages = {f"{LIST}?page=1": "".join(link(u) for u in urls)}
        pages.update({u: detail(t) for u, t in zip(urls, titles)})
        return FakeSite({**pages, **(extra or {})})

    def source(self, **config):
        # The seeded listing, as the loop claims it (Batch 24: every listing is a row)
        found = next(s for s in website.listings(self.conn) if s["url"] == LIST)
        return {**found, "config": {**found["config"], **config}}

    def run_site(self, site, **config):
        return website.run_once(self.conn, self.source(**config), site, delay=0)

    def health(self):
        return self.conn.execute(
            "select last_success_at, last_failure_at, last_error from public.sources "
            "where kind = 'website' and url = %s",
            (LIST,),
        ).fetchone()

    def test_a_second_run_stores_nothing_and_fetches_only_the_list(self):
        site = self.site(TITLE)
        self.assertTrue(self.run_site(site))
        site.requests.clear()
        self.assertTrue(self.run_site(site))
        self.assertEqual(self.notice_count(), 1)
        self.assertEqual(site.requests, [f"{LIST}?page=1"])

    def test_class_routines_are_collected_as_notices(self):
        routine = f"{SITE}/class_routine/collector-test"
        site = self.site(
            TITLE,
            extra={
                f"{LIST}?page=1": link(routine),
                routine: detail("CSE Routine Summer 2026"),
                f"{LIST}?page=2": link(f"{SITE}/notice_board/collector-test-0"),
            },
        )
        self.assertTrue(self.run_site(site))
        self.assertIn(routine, site.requests)
        self.assertEqual(self.notice_count("CSE Routine Summer 2026"), 1)
        self.assertEqual(self.notice_count(), 1)

    def test_a_backfill_reads_past_a_page_of_known_notices(self):
        # Routines posted before Batch 20 sit behind notices already stored
        site = self.site(TITLE)
        self.assertTrue(self.run_site(site))
        routine = f"{SITE}/class_routine/collector-test"
        site.pages.update(
            {f"{LIST}?page=2": link(routine), routine: detail("EEE Routine")}
        )

        site.requests.clear()
        self.assertTrue(self.run_site(site))
        self.assertEqual(site.requests, [f"{LIST}?page=1"])
        self.assertEqual(self.notice_count("EEE Routine"), 0)

        site.requests.clear()
        self.assertTrue(
            website.run_once(self.conn, self.source(), site, delay=0, backfill=True)
        )
        self.assertEqual(self.notice_count("EEE Routine"), 1)
        self.assertEqual(
            site.requests,
            [f"{LIST}?page=1", f"{LIST}?page=2", routine, f"{LIST}?page=3"],
        )

    def test_other_announcement_kinds_do_not_stop_the_search(self):
        # An event invitation is not collected, and a page of only those keeps the
        # search going to the notices behind it.
        site = self.site(
            TITLE,
            extra={
                f"{LIST}?page=1": link(f"{SITE}/event/collector-test"),
                f"{LIST}?page=2": link(f"{SITE}/notice_board/collector-test-0"),
            },
        )
        self.assertTrue(self.run_site(site))
        self.assertEqual(self.notice_count(), 1)
        self.assertNotIn(f"{SITE}/event/collector-test", site.requests)

    def test_a_listing_with_no_links_is_a_failure_not_a_quiet_day(self):
        before = self.health()[0]
        self.assertFalse(
            self.run_site(FakeSite({f"{LIST}?page=1": "<html>New design</html>"}))
        )
        success, failure, error = self.health()
        self.assertEqual(success, before)
        self.assertIsNotNone(failure)
        self.assertIn("layout", error)

    def test_an_unreadable_page_fails_the_run_but_keeps_the_rest(self):
        site = self.site(TITLE, "x")
        site.pages[f"{SITE}/notice_board/collector-test-1"] = "<html>New design</html>"
        before = self.health()[0]
        self.assertFalse(self.run_site(site))
        self.assertEqual(self.notice_count(), 1)
        self.assertEqual(self.health()[0], before)
        self.assertIn("could not be read", self.health()[2])

    def test_a_failed_run_finishes_on_the_next_one(self):
        second = f"{SITE}/notice_board/collector-test-1"
        site = self.site(TITLE, TITLE + " part two")
        page = site.pages[second]
        site.pages[second] = urllib.error.URLError("timed out")
        self.assertFalse(self.run_site(site))
        site.pages[second] = page
        self.assertTrue(self.run_site(site))
        self.assertEqual(self.notice_count(), 1)
        self.assertEqual(self.notice_count(TITLE + " part two"), 1)

    def test_a_listing_keeps_only_the_kinds_an_admin_ticked(self):
        routine = f"{SITE}/class_routine/collector-test"
        site = self.site(TITLE, extra={routine: detail("CSE Routine Summer 2026")})
        site.pages[f"{LIST}?page=1"] += link(routine)
        self.assertTrue(self.run_site(site, kinds=["notice_board"]))
        self.assertNotIn(routine, site.requests)
        self.assertEqual(self.notice_count(), 1)

    def test_a_listing_gives_its_label_and_department(self):
        # The model is down here, so the department comes from the source alone
        self.assertTrue(
            self.run_site(self.site(TITLE), trust="unverified", department="cse")
        )
        row = self.conn.execute(
            "select trust::text, department::text from public.notices where title = %s",
            (TITLE,),
        ).fetchone()
        self.assertEqual(row, ("unverified", "cse"))

    def test_a_listing_waits_its_own_delay(self):
        with mock.patch("website.time.sleep") as sleep:
            website.run_once(self.conn, {**self.source(), "delay": 5}, self.site(TITLE))
        self.assertEqual({call.args[0] for call in sleep.call_args_list}, {5})

    def test_the_site_being_down_is_recorded_without_touching_notices(self):
        total = self.scalar("select count(*) from public.notices")
        down = FakeSite({f"{LIST}?page=1": urllib.error.URLError("no route to host")})
        self.assertFalse(self.run_site(down))
        self.assertEqual(self.scalar("select count(*) from public.notices"), total)
        self.assertIn("no route", self.health()[2])


class RunWhenDue(DatabaseTest):
    """Batch 23: a collector runs when its interval has passed or an admin asked.
    Batch 24: it runs every source of its kind that is due, and none archived."""

    def set_source(self, **values):
        # As postgres: the collector itself cannot write these
        self.conn.execute("reset role")
        sets = ", ".join(f"{column} = {value}" for column, value in values.items())
        self.conn.execute(f"update public.sources set {sets} where url = %s", (LIST,))
        self.conn.execute("set local role ask_mu_collector")

    def due(self):
        return notices.claim_run(self.conn, notices.LISTINGS)

    def test_it_waits_for_its_interval(self):
        self.set_source(run_started_at="now() - interval '10 minutes'")
        self.assertFalse(self.due())
        self.set_source(run_started_at="now() - interval '15 minutes'")
        self.assertTrue(self.due())
        self.assertFalse(self.due(), "a started run is not started again")

    def test_fetch_now_runs_before_the_interval_once(self):
        self.set_source(
            run_started_at="now() - interval '1 minute'",
            fetch_requested_at="now() - interval '30 seconds'",
        )
        self.assertTrue(self.due())
        self.assertFalse(self.due(), "one request, one run")

    def test_a_paused_source_never_runs(self):
        self.set_source(is_active="false", run_started_at="null", fetch_requested_at="now()")
        self.assertFalse(self.due())

    def test_an_archived_source_never_runs(self):
        self.set_source(archived_at="now()", run_started_at="null", fetch_requested_at="now()")
        self.assertFalse(self.due())

    def test_each_listing_runs_with_its_own_settings(self):
        self.set_source(run_started_at="null")
        source = self.due()
        self.assertEqual(
            (source["url"], source["delay"], source["pages"], source["config"]["trust"]),
            (LIST, 2, 10, "official"),
        )
        self.assertIsNone(self.due(), "the page check is not a listing")
        self.assertIsNotNone(notices.claim_run(self.conn, notices.PAGE_CHECK))

    def test_the_loop_runs_only_when_due(self):
        self.set_source(run_started_at="now() - interval '1 hour'")
        run_once = mock.Mock()
        with (
            mock.patch("notices.connect", return_value=contextlib.nullcontext(self.conn)),
            mock.patch("notices.time.sleep", side_effect=[None, StopIteration]),
            self.assertRaises(StopIteration),
        ):
            notices.run_when_due(notices.LISTINGS, run_once)
        run_once.assert_called_once()
        self.assertEqual(run_once.call_args.args[1]["url"], LIST)


class Bot(DatabaseTest):
    def update(self, update_id=1, kind="channel_post", chat=-1, message_id=9, **fields):
        fields = fields or {"text": f"{TITLE}\nDetails"}
        post = {
            "message_id": message_id,
            "date": int(T0.timestamp()),
            "chat": {"id": chat, "title": "A chat", "username": "mu_channel"},
            **fields,
        }
        return {"update_id": update_id, kind: post}

    def test_a_post_from_a_connected_channel_lands_with_its_trust(self):
        self.assertEqual(telegram.handle_update(self.conn, self.update()), "new")
        trust = self.scalar(
            "select trust::text from public.notices where title = %s", TITLE
        )
        self.assertEqual(trust, "official")

    def test_a_channel_added_by_username_is_found_by_it(self):
        # Added on the Sources page before the bot could look up its chat ID
        self.conn.execute("set local role postgres")
        self.add_source("Collector test C", {"username": "mu_channel", "department": "cse"})
        self.conn.execute("set local role ask_mu_collector")
        self.assertEqual(telegram.handle_update(self.conn, self.update(chat=-777)), "new")
        department = self.scalar(
            "select department::text from public.notices where title = %s", TITLE
        )
        self.assertEqual(department, "cse")

    def test_an_archived_channel_is_ignored(self):
        self.conn.execute("set local role postgres")
        self.conn.execute(
            "update public.sources set archived_at = now() where id = %s", (self.a,)
        )
        self.assertIsNone(telegram.handle_update(self.conn, self.update()))

    def test_a_channel_nobody_connected_is_ignored(self):
        self.assertIsNone(telegram.handle_update(self.conn, self.update(chat=-999)))
        self.assertEqual(self.notice_count(), 0)

    def test_a_disconnected_channel_is_ignored(self):
        self.conn.execute("set local role postgres")
        self.conn.execute(
            "update public.sources set is_active = false where id = %s", (self.a,)
        )
        self.assertIsNone(telegram.handle_update(self.conn, self.update()))

    def test_a_redelivered_post_changes_nothing(self):
        telegram.handle_update(self.conn, self.update())
        self.assertEqual(telegram.handle_update(self.conn, self.update()), "known")
        self.assertEqual(self.notice_count(), 1)

    def test_an_edit_corrects_the_notice(self):
        telegram.handle_update(self.conn, self.update())
        edit = self.update(kind="edited_channel_post", text=f"{TITLE}\nMoved to Sunday")
        self.assertEqual(telegram.handle_update(self.conn, edit), "updated")
        body = self.scalar("select body from public.notices where title = %s", TITLE)
        self.assertEqual(body, "Moved to Sunday")
        self.assertEqual(self.notice_count(), 1)

    def test_an_edit_cannot_rewrite_a_notice_another_source_created(self):
        save_notice(self.cur, self.b, item(body="Website text"))
        telegram.handle_update(self.conn, self.update())
        edit = self.update(kind="edited_channel_post", text=f"{TITLE}\nChanged")
        self.assertEqual(telegram.handle_update(self.conn, edit), "known")
        body = self.scalar("select body from public.notices where title = %s", TITLE)
        self.assertEqual(body, "Website text")

    def test_an_album_is_one_notice_and_keeps_its_caption(self):
        for message_id, fields in ((1, {}), (2, {"caption": TITLE}), (3, {})):
            update = self.update(
                media_group_id="5", photo=[{}], message_id=message_id, **fields
            )
            telegram.handle_update(self.conn, update)
        titles = self.conn.execute(
            "select n.title from public.notices n "
            "join public.notice_sources ns on ns.notice_id = n.id where ns.source_id = %s",
            (self.a,),
        ).fetchall()
        self.assertEqual(titles, [(TITLE,)])

    def test_a_bad_post_is_skipped_and_the_posts_behind_it_arrive(self):
        bad = {
            "update_id": 1,
            "channel_post": {"chat": {"id": -1}, "message_id": 3, "text": "x"},
        }
        offset = telegram.poll(
            self.conn, lambda _: [bad, self.update(update_id=2)], None
        )
        self.assertEqual(offset, 3)
        self.assertEqual(self.notice_count(), 1)
        error = self.scalar(
            "select last_error from public.sources where id = %s", self.a
        )
        self.assertIn("date", error)

    def test_a_database_failure_does_not_confirm_the_post(self):
        with mock.patch.object(
            telegram, "handle_update", side_effect=psycopg.OperationalError
        ):
            with self.assertRaises(psycopg.OperationalError):
                telegram.poll(self.conn, lambda _: [self.update()], None)

    def test_a_missing_grant_does_not_confirm_the_post(self):
        denied = psycopg.errors.InsufficientPrivilege
        with mock.patch.object(telegram, "handle_update", side_effect=denied):
            with self.assertRaises(denied):
                telegram.poll(self.conn, lambda _: [self.update()], None)

    def test_a_quiet_round_counts_as_a_success(self):
        self.assertEqual(telegram.poll(self.conn, lambda _: [], 42), 42)
        self.assertIsNotNone(
            self.scalar(
                "select last_success_at from public.sources where id = %s", self.a
            )
        )


class EditRules(DatabaseTest):
    def test_a_hand_added_notice_is_never_rewritten(self):
        save_notice(self.cur, self.a, item())
        self.conn.execute("set local role postgres")
        self.conn.execute(
            "update public.notices set created_by = (select id from auth.users limit 1) "
            "where title = %s",
            (TITLE,),
        )
        changed = {**item(), "content_hash": "another"}
        self.assertFalse(update_notice(self.cur, self.a, changed))


class ModelCalls(unittest.TestCase):
    def test_a_service_that_is_down_gives_no_answer(self):
        with mock.patch(
            "urllib.request.urlopen", side_effect=urllib.error.URLError("refused")
        ):
            self.assertIsNone(notices.ask_model("/notice", {}))

    def test_a_timeout_gives_no_answer(self):
        with mock.patch("urllib.request.urlopen", side_effect=TimeoutError()):
            self.assertIsNone(notices.ask_model("/notice", {}))

    def test_a_broken_reply_gives_no_answer(self):
        reply = mock.MagicMock()
        reply.__enter__.return_value.read.return_value = b"<html>"
        with mock.patch("urllib.request.urlopen", return_value=reply):
            self.assertIsNone(notices.ask_model("/notice", {}))

    def test_the_keyword_category_stays_when_the_model_is_down(self):
        with mock.patch("notices.ask_model", return_value=None):
            read = notices.read_notice({**item(), "category": "holiday"})
        self.assertEqual(
            (read["category"], read["department"], read["batch"]),
            ("holiday", None, None),
        )

    def test_the_model_decides_category_and_audience(self):
        answer = {"category": "exam", "department": "cse", "batch": "58"}
        with mock.patch("notices.ask_model", return_value=answer):
            read = notices.read_notice(item())
        self.assertEqual(
            (read["category"], read["department"], read["batch"]),
            ("exam", "cse", "58"),
        )

    def test_the_exam_schedule_section_is_passed_on_as_the_category(self):
        url = f"{SITE}/exam_schedule/1"
        with mock.patch("notices.ask_model", return_value=None) as ask:
            notices.read_notice({**item(), "original_url": url})
        self.assertEqual(ask.call_args.args[1]["category"], "exam")

    def test_the_class_routine_section_is_passed_on_as_the_category(self):
        url = f"{SITE}/class_routine/dept-of-cse-routine-summer-2026"
        with mock.patch("notices.ask_model", return_value=None) as ask:
            notices.read_notice({**item(), "original_url": url})
        self.assertEqual(ask.call_args.args[1]["category"], "exam")

    def test_other_pages_leave_the_category_to_the_model(self):
        with mock.patch("notices.ask_model", return_value=None) as ask:
            notices.read_notice({**item(), "original_url": f"{SITE}/notice_board/1"})
        self.assertNotIn("category", ask.call_args.args[1])


class ModelCallSafety(unittest.TestCase):
    def test_a_bad_service_address_is_not_a_bad_post(self):
        with mock.patch("notices.MODEL_URL", "not a url"):
            self.assertIsNone(notices.ask_model("/notice", {}))

    def test_a_broken_reply_from_the_server_gives_no_answer(self):
        with mock.patch(
            "urllib.request.urlopen", side_effect=http.client.RemoteDisconnected("gone")
        ):
            self.assertIsNone(notices.ask_model("/notice", {}))

    def test_a_failure_is_logged_without_any_text(self):
        with (
            mock.patch("urllib.request.urlopen", side_effect=TimeoutError()),
            mock.patch("sys.stderr", new_callable=io.StringIO) as log,
        ):
            notices.ask_model("/notice", {"title": "Secret title"})
        self.assertIn("TimeoutError", log.getvalue())
        self.assertNotIn("Secret", log.getvalue())


class FilePosts(unittest.TestCase):
    SOURCE = {"name": "Channel", "config": {}}

    def post(self, file_id):
        return {
            "message_id": 7,
            "date": 1780000000,
            "chat": {"id": -1, "username": "c"},
            "document": {"file_name": "notice.pdf", "file_unique_id": file_id},
        }

    def test_two_files_on_one_day_are_two_notices(self):
        first = telegram.parse_post(self.post("A"), self.SOURCE)
        second = telegram.parse_post(self.post("B"), self.SOURCE)
        self.assertNotEqual(first["content_hash"], second["content_hash"])

    def test_a_text_post_keeps_its_old_hash(self):
        post = {
            "message_id": 7,
            "date": 1780000000,
            "chat": {"id": -1},
            "text": "Title\nBody",
        }
        parsed = telegram.parse_post(post, self.SOURCE)
        self.assertEqual(
            parsed["content_hash"],
            content_hash("Title", parsed["published_at"], "Body"),
        )

    def test_a_photo_uses_the_largest_size(self):
        post = {
            "message_id": 7,
            "date": 1780000000,
            "chat": {"id": -1},
            "photo": [{"file_unique_id": "small"}, {"file_unique_id": "large"}],
        }
        self.assertEqual(telegram.file_mark(post), "|large")


class ModelDecisions(DatabaseTest):
    BODY = "All classes are suspended on the fifth of November because of the rain."

    def answer(self, reading=None, same_as=None):
        """What the service would say: one reply per route."""

        def reply(path, payload):
            return {"/notice": reading, "/duplicate": same_as}[path]

        self.ask_model.side_effect = reply

    def test_a_new_notice_keeps_what_the_model_read(self):
        self.answer({"category": "class_change", "department": "cse", "batch": "58"})
        save_notice(self.cur, self.a, item())
        row = self.conn.execute(
            "select category, department, batch from public.notices where title = %s",
            (TITLE,),
        ).fetchone()
        self.assertEqual(row, ("class_change", "cse", "58"))

    def test_the_model_can_merge_posts_with_different_titles(self):
        save_notice(self.cur, self.a, item(body=self.BODY))
        first = self.scalar("select id from public.notices where title = %s", TITLE)
        self.answer(same_as={"id": str(first), "score": 0.99})
        other = item(title="Rain notice for everyone", external_id="2", body=self.BODY)
        self.assertEqual(save_notice(self.cur, self.b, other), "merged")
        self.assertEqual(self.links(), 2)

    def test_without_a_match_the_post_stays_separate(self):
        save_notice(self.cur, self.a, item(body=self.BODY))
        self.answer(same_as={"id": None, "score": 0.1})
        other = item(title="Rain notice for everyone", external_id="2", body=self.BODY)
        self.assertEqual(save_notice(self.cur, self.b, other), "new")

    def test_a_model_that_is_down_never_merges(self):
        save_notice(self.cur, self.a, item(body=self.BODY))
        other = item(title="Rain notice for everyone", external_id="2", body=self.BODY)
        self.assertEqual(save_notice(self.cur, self.b, other), "new")

    def test_a_bare_stored_notice_is_never_a_candidate(self):
        save_notice(self.cur, self.a, item(title="Holiday Notice"))
        self.ask_model.reset_mock()
        other = item(title="Rain notice for everyone", external_id="2", body=self.BODY)
        save_notice(self.cur, self.b, other)
        self.assertNotIn(
            "/duplicate", [call.args[0] for call in self.ask_model.call_args_list]
        )

    def test_a_short_title_with_a_short_caption_is_not_compared(self):
        save_notice(self.cur, self.a, item(body=self.BODY))
        self.ask_model.reset_mock()
        caption = item(title="Notice", external_id="2", body="See the attached file.")
        save_notice(self.cur, self.b, caption)
        self.assertNotIn(
            "/duplicate", [call.args[0] for call in self.ask_model.call_args_list]
        )

    def test_the_request_has_the_shape_the_service_expects(self):
        long_body = "x" * 9000 + self.BODY
        save_notice(self.cur, self.a, item(body=long_body))
        self.ask_model.reset_mock()
        other = item(title="Rain notice for everyone", external_id="2", body=long_body)
        save_notice(self.cur, self.b, other)
        payload = next(
            call.args[1]
            for call in self.ask_model.call_args_list
            if call.args[0] == "/duplicate"
        )
        self.assertEqual(set(payload), {"notice", "candidates"})
        self.assertEqual(set(payload["notice"]), {"title", "body"})
        self.assertEqual(set(payload["candidates"][0]), {"id", "title", "body"})
        self.assertEqual(len(payload["notice"]["body"]), notices.MODEL_TEXT_LIMIT)
        self.assertEqual(
            len(payload["candidates"][0]["body"]), notices.MODEL_TEXT_LIMIT
        )

    def test_a_merge_window_of_three_days_in_both_directions(self):
        # Far from real notices, which would otherwise be candidates too
        when = T0 + timedelta(days=2000)
        for days, compared in ((3, True), (-3, True), (4, False), (-4, False)):
            with self.subTest(days=days):
                title = f"Window notice {days}"
                stored = item(
                    title=title, external_id=title, published=when, body=self.BODY
                )
                save_notice(self.cur, self.a, stored)
                self.ask_model.reset_mock()
                other = item(
                    title=f"Another wording {days}",
                    external_id=f"other {days}",
                    body=self.BODY,
                    published=when + timedelta(days=days),
                )
                save_notice(self.cur, self.b, other)
                paths = [call.args[0] for call in self.ask_model.call_args_list]
                self.assertEqual("/duplicate" in paths, compared)
                when += timedelta(days=100)

    def test_an_official_copy_of_the_same_text_lifts_the_notice_to_official(self):
        same = item(trust="unverified", body=self.BODY)
        save_notice(self.cur, self.b, same)
        official = {
            **item(external_id="2", body=self.BODY),
            "content_hash": same["content_hash"],
        }
        self.assertEqual(save_notice(self.cur, self.a, official), "merged")
        self.assertEqual(
            self.scalar("select trust from public.notices where title = %s", TITLE),
            "official",
        )

    def test_an_unverified_copy_never_lowers_an_official_notice(self):
        same = item(body=self.BODY)
        save_notice(self.cur, self.a, same)
        copy = {
            **item(trust="unverified", external_id="2", body=self.BODY),
            "content_hash": same["content_hash"],
        }
        save_notice(self.cur, self.b, copy)
        self.assertEqual(
            self.scalar("select trust from public.notices where title = %s", TITLE),
            "official",
        )

    def test_a_bare_short_post_is_never_sent_for_matching(self):
        save_notice(self.cur, self.a, item(body=self.BODY))
        self.ask_model.reset_mock()
        save_notice(self.cur, self.b, item(title="Notice", external_id="2"))
        self.assertNotIn(
            "/duplicate", [call.args[0] for call in self.ask_model.call_args_list]
        )

    def test_an_official_post_is_never_compared_with_an_unverified_notice(self):
        save_notice(self.cur, self.b, item(trust="unverified", body=self.BODY))
        self.ask_model.reset_mock()
        other = item(title="Rain notice for everyone", external_id="2", body=self.BODY)
        save_notice(self.cur, self.a, other)
        self.assertNotIn(
            "/duplicate", [call.args[0] for call in self.ask_model.call_args_list]
        )

    def test_only_notices_near_in_time_are_compared(self):
        save_notice(self.cur, self.a, item(body=self.BODY))
        self.ask_model.reset_mock()
        far = item(
            title="Rain notice for everyone",
            external_id="2",
            body=self.BODY,
            published=T0 + timedelta(days=30),
        )
        save_notice(self.cur, self.b, far)
        self.assertNotIn(
            "/duplicate", [call.args[0] for call in self.ask_model.call_args_list]
        )

    def test_an_edit_with_the_model_down_keeps_the_stored_reading(self):
        self.answer({"category": "exam", "department": "eee", "batch": "58"})
        save_notice(self.cur, self.a, item())
        self.ask_model.side_effect = None
        self.ask_model.return_value = None
        edited = {**item(body="A typo fixed"), "content_hash": "edited"}
        self.assertTrue(update_notice(self.cur, self.a, edited))
        row = self.conn.execute(
            "select category, department, batch, body from public.notices where title = %s",
            (TITLE,),
        ).fetchone()
        self.assertEqual(row, ("exam", "eee", "58", "A typo fixed"))

    def test_a_private_channel_cannot_rewrite_a_notice_another_source_shares(self):
        private = {**item(body=self.BODY), "original_url": None}
        save_notice(self.cur, self.a, private)
        other = {**private, "external_id": "2", "trust": "unverified"}
        save_notice(self.cur, self.b, other)
        edited = {**other, "body": "Rewritten", "content_hash": "edited"}
        self.assertFalse(update_notice(self.cur, self.b, edited))

    def test_an_edit_is_read_again(self):
        save_notice(self.cur, self.a, item())
        self.answer({"category": "exam", "department": "eee", "batch": None})
        edited = {**item(body="Now an exam notice"), "content_hash": "edited"}
        self.assertTrue(update_notice(self.cur, self.a, edited))
        row = self.conn.execute(
            "select category, department from public.notices where title = %s", (TITLE,)
        ).fetchone()
        self.assertEqual(row, ("exam", "eee"))


class Reclassify(DatabaseTest):
    def test_collected_notices_are_read_again(self):
        save_notice(self.cur, self.a, item())
        self.ask_model.return_value = {
            "category": "result",
            "department": "law",
            "batch": None,
        }
        counts = notices.reclassify(self.conn)
        self.assertGreater(counts["result"], 0)
        row = self.conn.execute(
            "select category, department from public.notices where title = %s", (TITLE,)
        ).fetchone()
        self.assertEqual(row, ("result", "law"))

    def test_a_notice_added_by_a_person_keeps_their_choice(self):
        self.conn.execute("reset role")
        author = self.scalar("select id from auth.users limit 1")
        self.conn.execute(
            "insert into public.notices (title, category, created_by, content_hash) "
            "values ('Chosen by a person', 'event', %s, 'person-hash')",
            (author,),
        )
        self.conn.execute("set local role ask_mu_collector")
        self.ask_model.return_value = {
            "category": "result",
            "department": None,
            "batch": None,
        }
        notices.reclassify(self.conn)
        self.assertEqual(
            self.scalar(
                "select category from public.notices where content_hash = 'person-hash'"
            ),
            "event",
        )

    def test_a_person_keeps_their_choice_after_deleting_their_account(self):
        self.conn.execute("reset role")
        self.conn.execute(
            "insert into public.notices (title, category, created_by_role, content_hash) "
            "values ('Author has left', 'event', 'teacher', 'left-hash')"
        )
        self.conn.execute("set local role ask_mu_collector")
        self.ask_model.return_value = {
            "category": "result",
            "department": None,
            "batch": None,
        }
        notices.reclassify(self.conn)
        self.assertEqual(
            self.scalar(
                "select category from public.notices where content_hash = 'left-hash'"
            ),
            "event",
        )

    def test_the_exam_schedule_section_survives_a_reclassify(self):
        url = f"{SITE}/exam_schedule/9"
        save_notice(self.cur, self.a, {**item(), "original_url": url})
        self.ask_model.return_value = {
            "category": "exam",
            "department": None,
            "batch": None,
        }
        notices.reclassify(self.conn)
        calls = [
            call.args[1]
            for call in self.ask_model.call_args_list
            if call.args[0] == "/notice"
        ]
        self.assertTrue(any(call.get("category") == "exam" for call in calls))

    def test_it_stops_when_the_service_is_down(self):
        save_notice(self.cur, self.a, item())
        with self.assertRaises(SystemExit):
            notices.reclassify(self.conn)


if __name__ == "__main__":
    unittest.main()
