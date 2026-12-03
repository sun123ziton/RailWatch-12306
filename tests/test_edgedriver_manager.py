import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import edgedriver_manager as manager


class EdgeDriverTests(unittest.TestCase):
    def test_install_validates_build_and_preserves_existing_driver_on_mismatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "download.exe"
            source.write_bytes(b"new")
            target = Path(tmp) / "app"
            target.mkdir()
            destination = target / ("msedgedriver.exe" if manager.sys.platform == "win32" else "msedgedriver")
            destination.write_bytes(b"old")
            with patch.object(manager, "edge_binary", return_value="edge.exe"), \
                 patch.object(manager, "detect_edge_version", return_value="158.0.4370"), \
                 patch.object(manager.SeleniumManager, "binary_paths", return_value={"driver_path": str(source)}) as resolve, \
                 patch.object(manager, "driver_version", return_value="158.0.9999.1") as version:
                with self.assertRaisesRegex(RuntimeError, "不匹配"):
                    manager.install_driver(target)
                self.assertEqual(destination.read_bytes(), b"old")
                version.side_effect = ["157.0.1.2", "158.0.4370.45"]
                self.assertEqual(manager.install_driver(target), str(destination))
                self.assertEqual(destination.read_bytes(), b"new")
                self.assertIn("--avoid-browser-download", resolve.call_args.args[0])

    def test_missing_browser_reports_install_link(self):
        with patch.object(manager, "edge_binary", return_value=None):
            with self.assertRaisesRegex(RuntimeError, "microsoft.com/edge"):
                manager.install_driver("unused")

    def test_matching_running_driver_is_reused_without_download_or_replace(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / ("msedgedriver.exe" if manager.sys.platform == "win32" else "msedgedriver")
            dest.write_bytes(b"existing")
            with patch.object(manager, "edge_binary", return_value="edge.exe"), \
                 patch.object(manager, "detect_edge_version", return_value="158.0.4370"), \
                 patch.object(manager, "driver_version", return_value="158.0.4370.45"), \
                 patch.object(manager.SeleniumManager, "binary_paths") as download, \
                 patch.object(manager.os, "replace", side_effect=PermissionError("in use")) as replace:
                self.assertEqual(manager.install_driver(tmp), str(dest))
                download.assert_not_called()
                replace.assert_not_called()
                self.assertEqual(dest.read_bytes(), b"existing")
