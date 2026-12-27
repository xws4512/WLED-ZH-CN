"""Offline tests for release selection and fail-closed fetching."""
import unittest
from unittest.mock import patch
from pathlib import Path
from tempfile import TemporaryDirectory
from releases import candidates, unpack


class Releases(unittest.TestCase):
    def test_selection(self):
        rows = [{"tag_name": tag, "draft": draft, "prerelease": pre,
                 "id": i, "published_at": f"2026-01-0{i}"}
                for i, (tag, draft, pre) in enumerate([
                    ("v16.1.0-zh.1", False, False), ("v16.1.0-zh.2", False, False),
                    ("v16.2.0-zh.1", False, False), ("v16.2.0-zh.2", True, False),
                    ("v17.0.0-zh.1", False, True), ("v17.0.0", False, False)])]
        self.assertEqual([r["id"] for r in candidates(rows)], [2, 1, 0])

    @patch("releases.api", return_value=b"wrong")
    def test_corrupt_archive(self, _api):
        tag = "16.1.0-zh.1"
        names = [f"WLED_{tag}_{i}.bin" for i in range(29)] + [f"WLED-{tag}.zip"]
        assets = [dict(id=i, name=n, state="uploaded", size=123, digest="sha256:" + "0"*64)
                  for i, n in enumerate(names)]
        with TemporaryDirectory() as dest:
            with self.assertRaisesRegex(ValueError, "ZIP hash"):
                unpack({"tag_name": "v" + tag, "assets": assets}, Path(dest))
            self.assertEqual(list(Path(dest).iterdir()), [])


if __name__ == "__main__":
    unittest.main()
