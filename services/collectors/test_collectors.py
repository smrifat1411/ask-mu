"""Run with the local database up: uv run python -m unittest

The database tests use the real schema as the real collector role, and roll back.
"""

import hashlib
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
        one = self.parse(media_group_id="55", photo=[{}], message_id=8, caption="Sports day")
        two = self.parse(media_group_id="55", photo=[{}], message_id=9)
        self.assertEqual(one["external_id"], two["external_id"])

    def test_unknown_trust_is_never_official(self):
        post = self.post(text="Notice text")
        n = telegram.parse_post(post, {"name": "A channel", "config": {}})
        self.assertEqual(n["trust"], "unverified")


class DatabaseTest(unittest.TestCase):
    def setUp(self):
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

    def run_site(self, site):
        return website.run_once(self.conn, site, delay=0)

    def health(self):
        return self.conn.execute(
            "select last_success_at, last_failure_at, last_error from public.sources "
            "where kind = 'website' and name = %s",
            (website.SOURCE_NAME,),
        ).fetchone()

    def test_a_second_run_stores_nothing_and_fetches_only_the_list(self):
        site = self.site(TITLE)
        self.assertTrue(self.run_site(site))
        site.requests.clear()
        self.assertTrue(self.run_site(site))
        self.assertEqual(self.notice_count(), 1)
        self.assertEqual(site.requests, [f"{LIST}?page=1"])

    def test_a_page_of_routines_does_not_stop_the_search(self):
        site = self.site(
            TITLE,
            extra={
                f"{LIST}?page=1": link(f"{SITE}/class_routine/collector-test"),
                f"{LIST}?page=2": link(f"{SITE}/notice_board/collector-test-0"),
            },
        )
        self.assertTrue(self.run_site(site))
        self.assertEqual(self.notice_count(), 1)
        self.assertNotIn(f"{SITE}/class_routine/collector-test", site.requests)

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

    def test_the_site_being_down_is_recorded_without_touching_notices(self):
        total = self.scalar("select count(*) from public.notices")
        down = FakeSite({f"{LIST}?page=1": urllib.error.URLError("no route to host")})
        self.assertFalse(self.run_site(down))
        self.assertEqual(self.scalar("select count(*) from public.notices"), total)
        self.assertIn("no route", self.health()[2])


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
            update = self.update(media_group_id="5", photo=[{}], message_id=message_id, **fields)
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


if __name__ == "__main__":
    unittest.main()
