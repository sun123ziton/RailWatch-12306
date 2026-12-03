"""v1.2.3: packaged station snapshot + trusted CA, no first-launch download."""
import io
import json
import os
import ssl
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from gui_12306_0 import (
    CACHE_FILE,
    STATION_SEARCH_FILE,
    StationCodeResolver,
    bundled_station_dir,
    trusted_ca_bundle,
)
from railwatch_bridge import RailWatchBridge

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "railwatch_data"
SOURCE = "var station_names ='@bjb|北京北|VAP|beijingbei|bjb|0@shhq|上海虹桥|AOH|shanghaihongqiao|shhq|0';"


def _seed(directory: str) -> None:
    """Write a copy of the shipped snapshot into a temporary bundled dir."""
    for name in (CACHE_FILE, STATION_SEARCH_FILE):
        value = json.loads((SNAPSHOT / name).read_text(encoding="utf-8"))
        with open(os.path.join(directory, name), "w", encoding="utf-8") as handle:
            json.dump(value, handle, ensure_ascii=False)


class BundledStationDataTests(unittest.TestCase):
    def test_snapshot_is_shipped_and_consistent(self):
        codes = json.loads((SNAPSHOT / CACHE_FILE).read_text(encoding="utf-8"))
        index = json.loads((SNAPSHOT / STATION_SEARCH_FILE).read_text(encoding="utf-8"))
        self.assertGreater(len(codes), 3000)
        self.assertEqual(len(codes), len(index))
        self.assertTrue(all(codes.get(entry["name"]) == entry["code"] for entry in index))
        self.assertTrue(any(entry.get("pinyin") for entry in index))
        self.assertEqual(codes["北京"], "BJP")

    def test_spec_declares_snapshot_and_ca_bundle(self):
        spec = (ROOT / "RailWatch_runtime.spec").read_text(encoding="utf-8")
        self.assertIn("railwatch_data", spec)
        self.assertIn("station_codes_cache.json", spec)
        self.assertIn("station_search_cache.json", spec)
        self.assertIn("certifi", spec)

    def test_explicit_bundled_dir_seeds_a_cold_cache_without_network(self):
        with tempfile.TemporaryDirectory() as directory, \
                tempfile.TemporaryDirectory() as bundled:
            _seed(bundled)
            resolver = StationCodeResolver(directory, bundled_dir=bundled)
            with patch("gui_12306_0.urllib.request.urlopen",
                       side_effect=AssertionError("must not download")) as fetch:
                codes = resolver.load()
                self.assertEqual(codes["北京"], "BJP")
                self.assertEqual(resolver.get_code("上海虹桥"), "AOH")
                self.assertEqual(resolver.search("shhq")["items"][0]["code"], "AOH")
                fetch.assert_not_called()
            self.assertTrue(os.path.isfile(os.path.join(directory, CACHE_FILE)))
            self.assertTrue(os.path.isfile(os.path.join(directory, STATION_SEARCH_FILE)))
            self.assertIsNone(resolver.search("bjb")["warning"])

    def test_frozen_runtime_auto_detects_the_snapshot(self):
        with tempfile.TemporaryDirectory() as meipass, \
                tempfile.TemporaryDirectory() as directory:
            bundled = os.path.join(meipass, "railwatch_data")
            os.makedirs(bundled)
            _seed(bundled)
            with patch.object(sys, "_MEIPASS", meipass, create=True):
                self.assertEqual(bundled_station_dir(), bundled)
                resolver = StationCodeResolver(directory)
                with patch("gui_12306_0.urllib.request.urlopen",
                           side_effect=AssertionError("must not download")):
                    self.assertEqual(resolver.get_code("北京"), "BJP")
                    self.assertEqual(resolver.search("beijingbei")["items"][0]["code"], "VAP")

    def test_source_runs_keep_the_original_download_behaviour(self):
        self.assertIsNone(bundled_station_dir())
        with tempfile.TemporaryDirectory() as directory:
            resolver = StationCodeResolver(directory)
            with patch("gui_12306_0.urllib.request.urlopen",
                       return_value=io.BytesIO(SOURCE.encode("utf-8"))) as fetch:
                self.assertEqual(resolver.get_code("北京北"), "VAP")
                fetch.assert_called_once()

    def test_download_uses_a_trusted_ca_context(self):
        with tempfile.TemporaryDirectory() as directory:
            resolver = StationCodeResolver(directory)
            with patch("gui_12306_0.urllib.request.urlopen",
                       return_value=io.BytesIO(SOURCE.encode("utf-8"))) as fetch:
                resolver.load()
            kwargs = fetch.call_args.kwargs
            if trusted_ca_bundle():
                self.assertIsInstance(kwargs.get("context"), ssl.SSLContext)
            else:
                self.assertNotIn("context", kwargs)
            self.assertEqual(kwargs.get("timeout"), 20)

    def test_missing_snapshot_falls_back_to_download(self):
        with tempfile.TemporaryDirectory() as directory, \
                tempfile.TemporaryDirectory() as empty_bundled:
            resolver = StationCodeResolver(directory, bundled_dir=empty_bundled)
            with patch("gui_12306_0.urllib.request.urlopen",
                       return_value=io.BytesIO(SOURCE.encode("utf-8"))) as fetch:
                self.assertEqual(resolver.get_code("北京北"), "VAP")
                fetch.assert_called_once()

    def test_failed_load_warning_no_longer_promises_manual_typing(self):
        with tempfile.TemporaryDirectory() as directory, \
                patch("gui_12306_0.urllib.request.urlopen", side_effect=OSError("offline")), \
                patch("gui_12306_0.time.sleep"):
            warning = StationCodeResolver(directory).search("北京")["warning"]
            self.assertIsNotNone(warning)
            self.assertNotIn("仍可手动输入完整站名", warning)
            self.assertIn("更新站码数据", warning)

    def test_bridge_unavailable_warning_no_longer_promises_manual_typing(self):
        with tempfile.TemporaryDirectory() as directory, \
                patch("railwatch_bridge.CORE_AVAILABLE", False):
            bridge = RailWatchBridge(directory)
            warning = bridge.search_stations("北京")["warning"]
            self.assertNotIn("仍可手动输入完整站名", warning)
            bridge.notification_service.close()


if __name__ == "__main__":
    unittest.main()
