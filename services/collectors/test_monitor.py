"""Run with: uv run python -m unittest test_monitor (no database needed)."""

import json
import os
import tempfile
import time
import unittest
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
