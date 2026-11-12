"""Run with the local database up: uv run python -m unittest

The database tests use the real schema as the real collector role, and roll back.
"""

import io
import unittest
from pathlib import Path
from unittest import mock

import psycopg

import content
from test_collectors import DatabaseTest

SCRIPT = Path(__file__).parents[2] / "apps/web/supabase/scripts/approve-content.sql"
URL = "https://metrouni.edu.bd/sites/admission/programme-fee-structure"
VECTOR = [0.5] * 384


def row(key="loader-test-fees", **fields):
    return {
        "key": key,
        "kind": "admission",
        "topic": "fees",
        "title_en": "Undergraduate fees",
        "title_bn": "স্নাতক ফি",
        "body_en": "Admission fee: Tk 25,000.",
        "body_bn": "ভর্তি ফি: ২৫,০০০ টাকা।",
        "office": "Admission Office",
        "contact": "info@metrouni.edu.bd",
        "source_url": URL,
        "tags": ["fee"],
        **fields,
    }


def lines(*rows):
    return [("a.jsonl", number, item) for number, item in enumerate(rows, 1)]


class ContentTest(DatabaseTest):
    def setUp(self):
        super().setUp()
        self.embed = self.enterContext(
            mock.patch("content.ask_model", return_value=None)
        )
        # Only this test's rows: a loaded database would add to every count here
        self.as_postgres("delete from public.content returning 1")

    def as_postgres(self, sql, *params):
        self.conn.execute("reset role")
        try:
            return self.conn.execute(sql, params).fetchone()
        finally:
            self.conn.execute("set local role ask_mu_collector")

    def add_person(self, email, role="admin", status="approved"):
        person = self.as_postgres(
            "insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) "
            "values (gen_random_uuid(), %s, '{}', '{}') returning id",
            email,
        )[0]
        self.as_postgres(
            "update public.ask_mu_profiles set role = %s, status = %s "
            "where account_id = %s returning 1",
            role,
            status,
            person,
        )
        return person

    def approve(self, key="loader-test-fees"):
        person = self.add_person(f"{key}@test.com")
        self.as_postgres(
            "update public.content set last_reviewed_at = now(), owner = %s "
            "where key = %s returning 1",
            person,
            key,
        )

    def state(self, key="loader-test-fees"):
        return self.as_postgres(
            "select last_reviewed_at, owner, embedding_en, embedding_bn "
            "from public.content where key = %s",
            key,
        )

    def field(self, name, key="loader-test-fees"):
        # As postgres: the collector role may not read what a review or a check wrote
        return self.as_postgres(
            f"select {name} from public.content where key = %s", key
        )[0]

    def filled(self):
        self.embed.return_value = {"vector": VECTOR}
        content.fill_vectors(self.conn)
        self.embed.return_value = None


class Loading(ContentTest):
    def test_a_new_row_is_a_draft(self):
        self.assertEqual(content.load(self.conn, lines(row())), {"new": 1})
        self.assertEqual(self.state()[:2], (None, None))
        self.assertEqual(self.field("title_bn"), "স্নাতক ফি")
        self.assertEqual(self.field("kind::text"), "admission")
        self.assertEqual(self.field("tags"), ["fee"])

    def test_a_row_with_no_optional_fields_loads(self):
        bare = row()
        for name in ("topic", "office", "contact", "tags"):
            del bare[name]
        self.assertEqual(content.load(self.conn, lines(bare)), {"new": 1})
        self.assertEqual(self.field("tags"), [])
        self.assertEqual(content.load(self.conn, lines(bare)), {"same": 1})

    def test_a_second_run_changes_nothing(self):
        content.load(self.conn, lines(row()))
        self.approve()
        self.filled()
        before = self.state()
        self.embed.reset_mock()
        self.assertEqual(content.run(self.conn, lines(row())), {"same": 1})
        self.assertEqual(self.state(), before)
        self.embed.assert_not_called()

    def test_a_key_missing_from_the_files_is_left_alone(self):
        content.load(self.conn, lines(row(), row("loader-test-other")))
        self.approve("loader-test-other")
        self.assertEqual(content.load(self.conn, lines(row())), {"same": 1})
        self.assertIsNotNone(self.state("loader-test-other")[0])

    def test_a_row_edited_in_the_app_is_kept(self):
        content.load(self.conn, lines(row()))
        self.as_postgres(
            "update public.content set body_en = 'Edited.', edited_at = now() "
            "where key = 'loader-test-fees' returning 1"
        )
        changed = row(body_en="Admission fee: Tk 26,000.", body_bn="ভর্তি ফি: ২৬,০০০ টাকা।")
        self.assertEqual(content.load(self.conn, lines(changed)), {"kept": 1})
        self.assertEqual(self.field("body_en"), "Edited.")

    def test_a_change_is_audited_with_the_changed_fields_only(self):
        content.load(self.conn, lines(row()))
        content.load(self.conn, lines(row(contact="admission@metrouni.edu.bd")))
        self.assertEqual(
            self.as_postgres(
                "select actor, old_value, new_value from public.audit_log "
                "where action = 'content.change' and entity_id = 'loader-test-fees'"
            ),
            (
                None,
                {"contact": "info@metrouni.edu.bd"},
                {"contact": "admission@metrouni.edu.bd"},
            ),
        )

    def test_a_bad_row_is_refused_and_the_others_load(self):
        bad = row("loader-test-bad", body_bn="ভর্তি ফি: ২৬,০০০ টাকা।")
        with mock.patch("sys.stderr", new_callable=io.StringIO) as log:
            counts = content.load(self.conn, lines(bad, row()))
        self.assertEqual(counts, {"refused": 1, "new": 1})
        self.assertIn("figures differ", log.getvalue())
        self.assertEqual(
            self.scalar(
                "select count(*) from public.content where key = 'loader-test-bad'"
            ),
            0,
        )

    def test_a_bad_row_does_not_touch_the_stored_one(self):
        content.load(self.conn, lines(row()))
        self.approve()
        with mock.patch("sys.stderr", new_callable=io.StringIO):
            content.load(self.conn, lines(row(body_bn="ভর্তি ফি: ২৬,০০০ টাকা।")))
        self.assertIsNotNone(self.state()[0])

    def test_a_key_used_twice_keeps_the_first_row(self):
        second = row(body_en="Admission fee: Tk 25,000 now.")
        second["body_bn"] = "ভর্তি ফি: ২৫,০০০ টাকা এখন।"
        with mock.patch("sys.stderr", new_callable=io.StringIO) as log:
            counts = content.load(self.conn, lines(row(), second))
        self.assertEqual(counts, {"new": 1, "refused": 1})
        self.assertIn("twice", log.getvalue())
        self.assertEqual(self.field("body_en"), row()["body_en"])


class ChangedText(ContentTest):
    def changed_after_approval(self, **fields):
        content.load(self.conn, lines(row()))
        self.filled()
        self.approve()
        self.assertTrue(all(value is not None for value in self.state()))
        counts = content.load(self.conn, lines(row(**fields)))
        self.assertEqual(counts, {"changed": 1})

    def test_new_text_clears_the_review_the_owner_and_both_vectors(self):
        self.changed_after_approval(title_bn="স্নাতক ফি কাঠামো")
        self.assertEqual(self.state(), (None, None, None, None))
        self.assertEqual(self.field("title_bn"), "স্নাতক ফি কাঠামো")

    def test_a_new_body_in_either_language_counts(self):
        self.changed_after_approval(body_en="Admission fee: Tk 25,000 only.")
        self.assertEqual(self.state(), (None, None, None, None))

    def test_a_new_contact_counts(self):
        self.changed_after_approval(contact="admission@metrouni.edu.bd")
        self.assertEqual(self.state()[:2], (None, None))

    def test_a_new_source_link_counts_and_forgets_the_old_page_hash(self):
        content.load(self.conn, lines(row()))
        self.conn.execute(
            "update public.content set source_hash = 'old' "
            "where key = 'loader-test-fees'"
        )
        moved = URL + "-2026"
        self.assertEqual(
            content.load(self.conn, lines(row(source_url=moved))), {"changed": 1}
        )
        self.assertIsNone(self.field("source_hash"))

    def test_the_next_run_gives_the_changed_row_new_vectors(self):
        self.changed_after_approval(title_bn="স্নাতক ফি কাঠামো")
        self.embed.return_value = {"vector": VECTOR}
        self.assertEqual(content.fill_vectors(self.conn), {"embedded": 2})
        self.assertIsNotNone(self.state()[2])
        self.assertIsNone(self.state()[0])

    def test_the_collector_cannot_approve_what_it_loaded(self):
        content.load(self.conn, lines(row()))
        with (
            self.assertRaises(psycopg.errors.InsufficientPrivilege),
            self.conn.transaction(),
        ):
            self.conn.execute(
                "update public.content set last_reviewed_at = now() "
                "where key = 'loader-test-fees'"
            )


class Vectors(ContentTest):
    def test_each_language_is_sent_as_a_passage_of_title_then_body(self):
        content.load(self.conn, lines(row()))
        self.embed.return_value = {"vector": VECTOR}
        self.assertEqual(content.fill_vectors(self.conn), {"embedded": 2})
        sent = [call.args for call in self.embed.call_args_list]
        self.assertIn(
            (
                "/embed",
                {
                    "text": "Undergraduate fees\nAdmission fee: Tk 25,000.",
                    "kind": "passage",
                },
            ),
            sent,
        )
        self.assertIn(
            (
                "/embed",
                {"text": "স্নাতক ফি\nভর্তি ফি: ২৫,০০০ টাকা।", "kind": "passage"},
            ),
            sent,
        )

    def test_a_filled_row_is_not_sent_again(self):
        content.load(self.conn, lines(row()))
        self.filled()
        self.embed.reset_mock()
        self.assertEqual(content.fill_vectors(self.conn), {})
        self.embed.assert_not_called()

    def test_reembed_sends_filled_rows_again(self):
        content.load(self.conn, lines(row()))
        self.filled()
        self.embed.reset_mock()
        self.embed.return_value = {"vector": VECTOR}
        self.assertEqual(content.fill_vectors(self.conn, every=True), {"embedded": 2})

    def test_a_model_outage_does_not_stop_loading(self):
        counts = content.run(self.conn, lines(row(), row("loader-test-other")))
        self.assertEqual(counts, {"new": 2, "waiting": 4})
        self.assertEqual(self.state()[2:], (None, None))

    def test_an_outage_costs_one_call_not_one_per_row(self):
        content.run(self.conn, lines(row(), row("loader-test-other")))
        self.assertEqual(self.embed.call_count, 1)

    def test_the_next_run_fills_what_an_outage_left(self):
        content.run(self.conn, lines(row()))
        self.embed.return_value = {"vector": VECTOR}
        self.assertEqual(
            content.run(self.conn, lines(row())), {"same": 1, "embedded": 2}
        )
        self.assertIsNotNone(self.state()[3])

    def test_one_language_failing_keeps_the_other(self):
        content.load(self.conn, lines(row()))
        self.embed.side_effect = [{"vector": VECTOR}, None]
        self.assertEqual(content.fill_vectors(self.conn), {"embedded": 1, "waiting": 1})
        self.embed.side_effect = None
        self.assertIsNotNone(self.state()[2])
        self.assertIsNone(self.state()[3])

    def test_vectors_do_not_clear_an_approval(self):
        content.load(self.conn, lines(row()))
        self.approve()
        self.filled()
        self.assertIsNotNone(self.state()[0])


class ApproveScript(ContentTest):
    def run_script(self, email, key):
        sql = SCRIPT.read_text("utf-8")
        sql = sql.replace(":'email'", "%(email)s").replace(":'key'", "%(key)s")
        self.conn.execute("reset role")
        try:
            with self.conn.transaction():
                return self.conn.execute(sql, {"email": email, "key": key}).rowcount
        finally:
            self.conn.execute("set local role ask_mu_collector")

    def audit(self, key):
        return self.as_postgres(
            "select actor, action from public.audit_log "
            "where entity = 'content' and entity_id = %s",
            key,
        )

    def setUp(self):
        super().setUp()
        content.load(self.conn, lines(row(), row("loader-test-other")))
        self.admin = self.add_person("approver@test.com")

    def test_one_key_is_approved_for_the_named_admin(self):
        self.assertEqual(self.run_script("approver@test.com", "loader-test-fees"), 1)
        self.assertEqual(self.state()[1], self.admin)
        self.assertIsNotNone(self.state()[0])
        self.assertIsNone(self.state("loader-test-other")[0])

    def test_it_writes_the_audit_log(self):
        self.run_script("approver@test.com", "loader-test-fees")
        self.assertEqual(
            self.audit("loader-test-fees"), (self.admin, "content.review_script")
        )

    def test_all_approves_every_draft_and_only_drafts(self):
        self.approve("loader-test-other")
        self.conn.execute(
            "update public.content set needs_review = true "
            "where key = 'loader-test-other'"
        )
        drafts = self.as_postgres(
            "select count(*) from public.content where last_reviewed_at is null"
        )[0]
        self.assertEqual(self.run_script("approver@test.com", "all"), drafts)
        self.assertIsNotNone(self.state()[0])
        self.assertTrue(self.field("needs_review", "loader-test-other"))
        self.assertIsNone(self.audit("loader-test-other"))

    def test_one_key_clears_the_source_warning(self):
        self.approve("loader-test-other")
        self.conn.execute(
            "update public.content set needs_review = true "
            "where key = 'loader-test-other'"
        )
        self.run_script("approver@test.com", "loader-test-other")
        self.assertFalse(self.field("needs_review", "loader-test-other"))

    def test_a_person_who_is_not_an_admin_approves_nothing(self):
        self.add_person("student@test.com", role="student")
        self.add_person("pending@test.com", status="pending")
        self.assertEqual(self.run_script("student@test.com", "all"), 0)
        self.assertEqual(self.run_script("pending@test.com", "all"), 0)
        self.assertEqual(self.run_script("nobody@test.com", "all"), 0)
        self.assertIsNone(self.state()[0])

    def test_an_unknown_key_approves_nothing(self):
        self.assertEqual(self.run_script("approver@test.com", "no-such-key"), 0)

    def test_one_incomplete_draft_stops_the_whole_run(self):
        self.as_postgres(
            "insert into public.content (kind, key, title_en) "
            "values ('service', 'loader-test-rough', 'English only') returning 1"
        )
        with self.assertRaises(psycopg.errors.CheckViolation):
            self.run_script("approver@test.com", "all")
        self.assertIsNone(self.state()[0])


if __name__ == "__main__":
    unittest.main()
