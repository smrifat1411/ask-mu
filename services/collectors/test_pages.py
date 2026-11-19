"""Run with the local database up: uv run python -m unittest

The database tests use the real schema as the real collector role, and roll back.
"""

import json
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

import content
import pages
from test_collectors import FakeSite
from test_content import ContentTest, lines, row

URL = "https://metrouni.edu.bd/sites/admission/programme-fee-structure"
OTHER = "https://metrouni.edu.bd/sites/admission/scholarship-aid"
TEXT = "Tuition per credit is Tk 3,500 and the admission fee is Tk 25,000 for all programmes."
NEW_TEXT = TEXT.replace("3,500", "3,800")


def site_page(text, events="Essay contest", year="2026"):
    """The shape of the real site: a header with live events, then two main tags."""
    return (
        "<html><head><script>var token = 'abc';</script></head><body>"
        f'<header class="glass-nav"><nav><a href="/event">{events}</a></nav></header>'
        '<main><header class="hero-header"><h1>Programme Fee</h1></header>'
        '<aside class="col-lg-3"><nav><a href="/x">Side link</a></nav></aside>'
        f'<main class="col-lg-9"><article><p>{text}</p></article></main></main>'
        f"<footer><p>© {year} Metropolitan University.</p></footer></body></html>"
    )


class MainText(unittest.TestCase):
    def test_it_keeps_the_content_column_only(self):
        self.assertEqual(pages.main_text(site_page(TEXT)), TEXT)

    def test_a_new_event_in_the_header_changes_nothing(self):
        self.assertEqual(
            pages.main_text(site_page(TEXT, events="জাতীয় দিবস")),
            pages.main_text(site_page(TEXT)),
        )

    def test_a_new_year_in_the_footer_changes_nothing(self):
        self.assertEqual(
            pages.main_text(site_page(TEXT, year="2027")),
            pages.main_text(site_page(TEXT)),
        )

    def test_a_changed_figure_changes_the_hash(self):
        self.assertNotEqual(
            pages.page_hash(pages.main_text(site_page(TEXT))),
            pages.page_hash(pages.main_text(site_page(NEW_TEXT))),
        )

    def test_spacing_and_tags_do_not_change_the_hash(self):
        spaced = site_page(TEXT.replace(" is ", "\n   <b>is</b>\n "))
        self.assertEqual(pages.main_text(spaced), TEXT)

    def test_a_script_inside_the_content_is_not_text(self):
        page = site_page(TEXT + "<script>var nonce = 'x1';</script>")
        self.assertEqual(pages.main_text(page), TEXT)

    def test_a_page_with_one_main_still_works(self):
        page = f"<header>Menu</header><main><p>{TEXT}</p></main><footer>Foot</footer>"
        self.assertEqual(pages.main_text(page), TEXT)

    def test_bangla_text_is_kept(self):
        text = "ভর্তি ফি ২৫,০০০ টাকা এবং প্রতি ক্রেডিট ৩,৫০০ টাকা, সব প্রোগ্রামের জন্য একই নিয়ম।"
        self.assertEqual(pages.main_text(site_page(text)), text)

    def test_a_page_with_no_main_has_no_text(self):
        self.assertIsNone(pages.main_text("<html><h1>Site maintenance</h1></html>"))

    def test_a_main_that_never_closes_has_no_text(self):
        self.assertIsNone(pages.main_text(f"<main><p>{TEXT}</p>"))

    def test_an_almost_empty_main_has_no_text(self):
        self.assertIsNone(pages.main_text(site_page("Server error")))
        self.assertIsNone(pages.main_text(site_page("")))


class PageTest(ContentTest):
    def setUp(self):
        super().setUp()
        self.source = pages.source_id(self.conn)
        # An earlier real run must not decide what these tests see
        self.as_postgres(
            "update public.sources set last_success_at = null, last_failure_at = null, "
            "last_error = null where id = %s returning 1",
            self.source,
        )
        content.load(
            self.conn,
            lines(
                row("page-test-fees", source_url=URL),
                row("page-test-waiver", source_url=URL),
                row("page-test-aid", source_url=OTHER),
            ),
        )

    def run_site(self, site):
        return pages.run_once(self.conn, site, delay=0)

    def site(self, text=TEXT, other=TEXT):
        return FakeSite({URL: site_page(text), OTHER: site_page(other)})

    def flagged(self):
        keys = self.as_postgres(
            "select coalesce(array_agg(key order by key), '{}') "
            "from public.content where needs_review"
        )
        return keys[0]

    def field(self, name, key="page-test-fees"):
        return super().field(name, key)

    def health(self):
        return self.conn.execute(
            "select last_success_at, last_failure_at, last_error from public.sources "
            "where id = %s",
            (self.source,),
        ).fetchone()


class FirstRun(PageTest):
    def test_the_first_run_stores_hashes_and_flags_nothing(self):
        self.assertTrue(self.run_site(self.site()))
        self.assertEqual(self.flagged(), [])
        self.assertEqual(self.field("source_hash"), pages.page_hash(TEXT))
        self.assertIsNotNone(self.field("source_checked_at"))
        self.assertIsNone(self.field("source_changed_at"))

    def test_each_page_is_fetched_once_however_many_rows_use_it(self):
        site = self.site()
        self.run_site(site)
        self.assertEqual(sorted(site.requests), sorted([URL, OTHER]))

    def test_a_row_added_later_flags_nothing_on_its_first_check(self):
        self.run_site(self.site())
        content.load(self.conn, lines(row("page-test-new", source_url=URL)))
        self.run_site(self.site(text=NEW_TEXT))
        self.assertNotIn("page-test-new", self.flagged())
        self.assertEqual(self.flagged(), ["page-test-fees", "page-test-waiver"])

    def test_an_uploaded_row_is_not_checked(self):
        # Batch 19b: an admin re-reads their own links; a Telegram page changes daily
        self.as_postgres(
            "insert into public.content (key, kind, title_en, body_en, source_url) "
            "values ('upload-page-test', 'general', 'Upload', 'Text.', 'https://t.me/x/1') "
            "returning 1"
        )
        site = self.site()
        self.run_site(site)
        self.assertNotIn("https://t.me/x/1", site.requests)

    def test_a_rejected_row_is_not_checked(self):
        # 2026-11-19: 7 teachers who left answered 404 and failed every run
        self.as_postgres(
            "update public.content set rejected_at = now() "
            "where key = 'page-test-aid' returning 1"
        )
        site = self.site()
        self.assertTrue(self.run_site(site))
        self.assertNotIn(OTHER, site.requests)

    def test_requests_are_two_seconds_apart(self):
        with mock.patch("pages.time.sleep") as sleep:
            pages.run_once(self.conn, self.site())
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [2, 2])


class ChangedPage(PageTest):
    def test_the_same_page_flags_nothing(self):
        self.run_site(self.site())
        self.run_site(self.site())
        self.assertEqual(self.flagged(), [])
        self.assertIsNone(self.field("source_changed_at"))

    def test_a_new_header_or_footer_flags_nothing(self):
        self.run_site(self.site())
        noisy = site_page(TEXT, events="জাতীয় দিবস", year="2027")
        self.run_site(FakeSite({URL: noisy, OTHER: noisy}))
        self.assertEqual(self.flagged(), [])

    def test_changed_text_flags_every_row_of_that_page_and_no_other(self):
        self.run_site(self.site())
        self.assertTrue(self.run_site(self.site(text=NEW_TEXT)))
        self.assertEqual(self.flagged(), ["page-test-fees", "page-test-waiver"])
        self.assertIsNotNone(self.field("source_changed_at"))
        self.assertIsNone(self.field("source_changed_at", "page-test-aid"))
        self.assertEqual(self.field("source_hash"), pages.page_hash(NEW_TEXT))

    def test_a_flag_keeps_the_row_approved(self):
        self.run_site(self.site())
        self.approve("page-test-fees")
        self.run_site(self.site(text=NEW_TEXT))
        self.assertEqual(self.field("needs_review"), True)
        self.assertIsNotNone(self.field("last_reviewed_at"))

    def test_a_page_that_stays_changed_keeps_the_first_date(self):
        self.run_site(self.site())
        self.run_site(self.site(text=NEW_TEXT))
        self.conn.execute(
            "update public.content set source_changed_at = '2026-01-01+00' "
            "where source_url = %s",
            (URL,),
        )
        self.run_site(self.site(text=NEW_TEXT))
        self.assertEqual(self.field("source_changed_at::date::text"), "2026-01-01")

    def test_the_run_reports_how_many_it_flagged(self):
        self.run_site(self.site())
        counts, failed = pages.check_pages(self.conn, self.site(text=NEW_TEXT), delay=0)
        self.assertEqual(counts, {"checked": 2, "flagged": 2})
        self.assertEqual(failed, [])


class FailedFetch(PageTest):
    def checked_then(self, page):
        self.run_site(self.site())
        self.conn.execute(
            "update public.content set source_checked_at = '2026-01-01+00' "
            "where source_url = %s",
            (URL,),
        )
        self.assertFalse(self.run_site(FakeSite({URL: page, OTHER: site_page(TEXT)})))

    def test_a_failed_fetch_flags_nothing_and_keeps_the_hash(self):
        self.checked_then(urllib.error.URLError("timed out"))
        self.assertEqual(self.flagged(), [])
        self.assertEqual(self.field("source_hash"), pages.page_hash(TEXT))
        self.assertEqual(self.field("source_checked_at::date::text"), "2026-01-01")
        self.assertIsNone(self.field("source_changed_at"))

    def test_an_http_error_flags_nothing(self):
        self.checked_then(urllib.error.HTTPError(URL, 503, "Unavailable", {}, None))
        self.assertEqual(self.flagged(), [])

    def test_a_timeout_flags_nothing(self):
        self.checked_then(TimeoutError())
        self.assertEqual(self.flagged(), [])

    def test_an_error_page_sent_as_200_flags_nothing(self):
        self.checked_then("<html><h1>Site maintenance</h1></html>")
        self.assertEqual(self.flagged(), [])

    def test_a_redesign_flags_nothing_and_shows_as_a_failure(self):
        self.run_site(self.site())
        redesign = "<div id='app'>Welcome to the new site</div>"
        self.assertFalse(self.run_site(FakeSite({URL: redesign, OTHER: redesign})))
        self.assertEqual(self.flagged(), [])
        self.assertIn("2 pages could not be read", self.health()[2])

    def test_one_failed_page_does_not_stop_the_others(self):
        self.run_site(self.site())
        site = FakeSite(
            {URL: urllib.error.URLError("refused"), OTHER: site_page(NEW_TEXT)}
        )
        self.assertFalse(self.run_site(site))
        self.assertEqual(self.flagged(), ["page-test-aid"])

    def test_a_failure_shows_in_source_health(self):
        self.checked_then(urllib.error.URLError("timed out"))
        _, failure, error = self.health()
        self.assertIsNotNone(failure)
        self.assertIn("1 pages could not be read", error)
        self.assertIn(URL, error)

    def test_a_failed_run_does_not_count_as_a_success(self):
        self.assertFalse(self.run_site(FakeSite({URL: urllib.error.URLError("x")})))
        self.assertIsNone(self.health()[0])

    def test_the_next_good_run_finishes_the_job(self):
        self.checked_then(urllib.error.URLError("timed out"))
        self.assertTrue(self.run_site(self.site(text=NEW_TEXT)))
        self.assertEqual(self.flagged(), ["page-test-fees", "page-test-waiver"])


class Health(PageTest):
    def test_a_good_run_reports_success_to_its_own_row(self):
        self.assertIsNone(self.health()[0])
        self.assertTrue(self.run_site(self.site()))
        self.assertIsNotNone(self.health()[0])

    def test_it_does_not_report_to_the_website_row(self):
        website = self.conn.execute(
            "select last_success_at from public.sources where name = 'MU Website Notices'"
        ).fetchone()
        self.run_site(self.site())
        self.assertEqual(
            self.conn.execute(
                "select last_success_at from public.sources "
                "where name = 'MU Website Notices'"
            ).fetchone(),
            website,
        )


class Purge(PageTest):
    def add_question(self, age):
        self.as_postgres(
            "insert into public.chat_unanswered (message, reason, created_at) "
            "values ('page test', 'no_match', now() - %s::interval) returning 1",
            age,
        )

    def questions(self):
        return self.as_postgres(
            "select count(*) from public.chat_unanswered where message = 'page test'"
        )[0]

    def test_the_daily_run_deletes_old_chat_logs(self):
        self.add_question("2 years")
        self.add_question("1 day")
        self.run_site(self.site())
        self.assertEqual(self.questions(), 1)

    def test_the_site_being_down_does_not_keep_logs_past_their_year(self):
        self.add_question("2 years")
        self.run_site(
            FakeSite({URL: urllib.error.URLError("x"), OTHER: TimeoutError()})
        )
        self.assertEqual(self.questions(), 0)


class SavedPages(PageTest):
    def folder(self, saved):
        folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        (folder / "pages").mkdir()
        index = []
        for number, (url, page) in enumerate(saved.items()):
            (folder / "pages" / f"{number}.html").write_text(page, "utf-8")
            index.append({"url": url, "status": 200, "file": f"{number}.html"})
        (folder / "index.jsonl").write_text(
            "\n".join(json.dumps(entry) for entry in index), "utf-8"
        )
        return folder

    def test_first_hashes_come_from_the_saved_pages_with_no_flag(self):
        folder = self.folder({URL: site_page(TEXT), OTHER: site_page(TEXT)})
        counts = pages.load_saved_pages(self.conn, folder)
        self.assertEqual(counts, {"stored": 3})
        self.assertEqual(self.field("source_hash"), pages.page_hash(TEXT))
        self.assertEqual(self.flagged(), [])

    def test_it_touches_no_network(self):
        folder = self.folder({URL: site_page(TEXT), OTHER: site_page(TEXT)})
        with mock.patch("urllib.request.urlopen", side_effect=AssertionError):
            pages.load_saved_pages(self.conn, folder)

    def test_a_later_live_change_against_the_saved_copy_is_caught(self):
        pages.load_saved_pages(
            self.conn, self.folder({URL: site_page(TEXT), OTHER: site_page(TEXT)})
        )
        self.run_site(self.site(text=NEW_TEXT))
        self.assertEqual(self.flagged(), ["page-test-fees", "page-test-waiver"])

    def test_a_stored_hash_is_never_replaced_by_an_old_copy(self):
        self.run_site(self.site())
        folder = self.folder({URL: site_page(NEW_TEXT), OTHER: site_page(NEW_TEXT)})
        self.assertEqual(pages.load_saved_pages(self.conn, folder)["stored"], 0)
        self.assertEqual(self.field("source_hash"), pages.page_hash(TEXT))
        self.assertEqual(self.flagged(), [])

    def test_a_page_never_saved_waits_for_the_live_check(self):
        counts = pages.load_saved_pages(self.conn, self.folder({URL: site_page(TEXT)}))
        self.assertEqual(counts, {"stored": 2, "no saved page": 1})
        self.assertIsNone(self.field("source_hash", "page-test-aid"))


if __name__ == "__main__":
    unittest.main()
