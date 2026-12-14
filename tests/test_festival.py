"""The local atlas is indexed by the original dictionary keys, never by emoji."""
import re
import unittest
from pathlib import Path

from shiritori import CARDS


class FestivalAtlasTests(unittest.TestCase):
    def test_coverage_and_positions(self):
        assets = Path(__file__).resolve().parents[1] / "assets" / "festival"
        css = (assets / "pieces.css").read_text(encoding="utf-8")
        positions = re.findall(r'\[data-piece="(\w+)"\].*?--piece: ([\d.]+)% ([\d.]+)%', css)
        expected = [card[0] for card in CARDS] + ["lantern", "trophy"]
        self.assertEqual([entry[0] for entry in positions], expected)
        for i, (key, x, y) in enumerate(positions):
            with self.subTest(key=key):
                self.assertAlmostEqual(float(x), 100 * (i % 12) / 11, places=5)
                self.assertAlmostEqual(float(y), 100 * (i // 12) / 8, places=5)
        data = (assets / "pieces.webp").read_bytes()
        self.assertEqual(data[8:16], b"WEBPVP8X")
        self.assertEqual(int.from_bytes(data[24:27], "little") + 1, 12 * 144)
        self.assertEqual(int.from_bytes(data[27:30], "little") + 1, 9 * 144)
