"""Run with: uv run python -m unittest test_monitor (no database needed)."""

import json
import os
import tempfile
import time
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

import monitor


class AlertsTest(unittest.TestCase):
    def rounds(self, results):
        """Runs one round per result of a single check; returns the alerts sent."""
        sent, fails = [], {}
        answers = iter(results)
        with (
            mock.patch.object(monitor, "CHECKS", {"site": lambda: next(answers)}),
            mock.patch.object(monitor, "alert", sent.append),
            mock.patch("builtins.print"),
        ):
            for _ in results:
                monitor.run_round(fails)
        return sent

    def test_one_failed_round_sends_nothing(self):
        self.assertEqual(self.rounds(["down", None]), [])

    def test_two_failed_rounds_send_one_alert_and_recovery_one_more(self):
        sent = self.rounds(["down", "down", "down", "down", None, None])
        self.assertEqual(
            sent, ["Ask MU: site failing. down", "Ask MU: site working again."]
        )

    def test_a_check_that_raises_counts_as_failed(self):
        def broken():
            raise ConnectionRefusedError("refused")

        sent, fails = [], {}
        with (
            mock.patch.object(monitor, "CHECKS", {"model service": broken}),
            mock.patch.object(monitor, "alert", sent.append),
            mock.patch("builtins.print"),
        ):
            monitor.run_round(fails)
            monitor.run_round(fails)
        self.assertEqual(
            sent, ["Ask MU: model service failing. ConnectionRefusedError: refused"]
        )


class TelegramTest(unittest.TestCase):
    def test_an_alert_goes_to_the_admin_chat(self):
        with (
            mock.patch.object(monitor, "TELEGRAM_BOT_TOKEN", "123:abc"),
            mock.patch.object(monitor, "ALERT_CHAT_ID", "42"),
            mock.patch.object(monitor, "fetch") as fetch,
            mock.patch("builtins.print"),
        ):
            monitor.alert("Ask MU: site failing. down")
        url, = fetch.call_args.args
        self.assertEqual(url, "https://api.telegram.org/bot123:abc/sendMessage")
        self.assertEqual(
            json.loads(fetch.call_args.kwargs["data"]),
            {"chat_id": "42", "text": "Ask MU: site failing. down"},
        )

    def test_a_failed_send_does_not_stop_the_monitor(self):
        with (
            mock.patch.object(monitor, "TELEGRAM_BOT_TOKEN", "123:abc"),
            mock.patch.object(monitor, "ALERT_CHAT_ID", "42"),
            mock.patch.object(monitor, "fetch", side_effect=OSError("network down")),
            mock.patch("builtins.print") as printed,
        ):
            monitor.alert("Ask MU: site failing. down")
        self.assertIn("Alert not sent: OSError: network down", str(printed.call_args_list))


class TickTest(unittest.TestCase):
    """Batch 23: every 15 s the monitor reports and sends a test alert an admin asked for."""

    def tick(self, waiting, sent=None, token="123:abc", rules=(5, 2, 26)):
        conn = mock.MagicMock()
        conn.__enter__.return_value = conn
        # The tick's row, then no channel test waiting
        conn.execute.return_value.fetchone.side_effect = [(waiting, *rules), None]
        self.addCleanup(monitor.RULES.update, dict(monitor.RULES))
        with (
            mock.patch.object(monitor, "DATABASE_URL", "postgresql://test"),
            mock.patch.object(monitor, "TELEGRAM_BOT_TOKEN", token),
            mock.patch.object(monitor, "ALERT_CHAT_ID", "42"),
            mock.patch.object(monitor.psycopg, "connect", return_value=conn),
            mock.patch.object(monitor, "alert", return_value=sent) as alert,
        ):
            monitor.tick()
        return conn, alert

    def test_it_says_whether_alerts_can_go_out(self):
        conn, _ = self.tick(False, token="")
        self.assertEqual(
            conn.execute.call_args_list[0].args,
            ("select * from public.ask_mu_monitor_tick(%s)", (False,)),
        )

    def test_a_waiting_test_is_sent_and_its_result_reported(self):
        conn, alert = self.tick(True, sent="HTTPError: HTTP Error 400: Bad Request")
        alert.assert_called_once()
        self.assertIn(
            mock.call("select public.ask_mu_test_alert_done(%s)", ("HTTPError: HTTP Error 400: Bad Request",)),
            conn.execute.call_args_list,
        )

    def test_the_alert_rules_come_from_the_sources_page(self):
        self.tick(False, rules=(1, 3, 30))
        self.assertEqual(monitor.RULES, {"every": 60, "after": 3, "backup": 30 * 3600})

    def test_nothing_waiting_sends_nothing(self):
        _, alert = self.tick(False)
        alert.assert_not_called()

    def test_the_database_being_down_does_not_stop_the_monitor(self):
        with (
            mock.patch.object(monitor, "DATABASE_URL", "postgresql://test"),
            mock.patch.object(monitor.psycopg, "connect", side_effect=monitor.psycopg.OperationalError("down")),
            mock.patch("builtins.print") as printed,
        ):
            monitor.tick()
        self.assertIn("Tick failed: OperationalError", str(printed.call_args_list))


class ChannelTest(unittest.TestCase):
    """Batch 24: before an admin saves a channel, the monitor asks Telegram about it."""

    def ask(self, answers, token="123:abc"):
        def get(url):
            answer = answers[url.split("/")[-1].split("?")[0]]
            if isinstance(answer, Exception):
                raise answer
            return {"result": answer}

        with mock.patch.object(monitor, "TELEGRAM_BOT_TOKEN", token):
            return monitor.test_channel("@mu_channel", get)

    def test_without_a_bot_it_says_unchecked(self):
        self.assertEqual(self.ask({}, token=""), ("unchecked", None, None))

    def test_a_channel_the_bot_administers_passes_with_its_chat_id(self):
        answers = {
            "getChat": {"id": -100123, "type": "channel", "username": "mu_channel", "title": "MU"},
            "getMe": {"id": 7},
            "getChatMember": {"status": "administrator"},
        }
        self.assertEqual(
            self.ask(answers),
            ("ok", {"chat_id": "-100123", "username": "mu_channel", "title": "MU"}, None),
        )

    def test_the_bot_must_be_an_admin_and_see_a_channel(self):
        answers = {
            "getChat": {"id": -100123, "type": "channel", "title": "MU"},
            "getMe": {"id": 7},
            "getChatMember": {"status": "member"},
        }
        self.assertEqual(self.ask(answers)[2], "ask_mu_test_telegram_not_admin")
        answers["getChat"] = {"id": 5, "type": "group"}
        self.assertEqual(self.ask(answers)[2], "ask_mu_test_telegram_not_channel")
        answers["getChat"] = urllib.error.HTTPError("x", 400, "Bad Request", {}, None)
        self.assertEqual(self.ask(answers)[2], "ask_mu_test_telegram_unseen")


class BackupTest(unittest.TestCase):
    def test_backup_age(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(
            monitor, "BACKUPS", Path(folder)
        ):
            self.assertEqual(monitor.check_backup(), "no backup in the last 26 hours")
            dump = Path(folder) / "2026-11-11T2100.dump"
            dump.write_bytes(b"x")
            old = time.time() - 27 * 3600
            os.utime(dump, (old, old))
            self.assertEqual(monitor.check_backup(), "no backup in the last 26 hours")
            (Path(folder) / "2026-11-12T2100.dump").write_bytes(b"x")
            self.assertIsNone(monitor.check_backup())


if __name__ == "__main__":
    unittest.main()
