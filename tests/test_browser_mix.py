"""Channel handover without a display, browser bridge or any real save."""
import ast
from pathlib import Path
from types import SimpleNamespace
import unittest


class BrowserMix(unittest.TestCase):
    def setUp(self):
        path = Path(__file__).resolve().parents[1] / "game.py"
        tree = ast.parse(path.read_text(encoding="utf8"))
        cls = next(n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == "NumberRush")
        method = next(n for n in cls.body if getattr(n, "name", None) == "sync_browser_mix")
        self.levels = [0.21, 0.6, 0.0, 0.83]
        self.channels = [SimpleNamespace(gain=v) for v in self.levels]
        self.env = dict(pyxel=SimpleNamespace(channels=self.channels), browser_document=object())
        exec(compile(ast.Module(body=[method], type_ignores=[]), str(path), "exec"), self.env)
        self.stage = None
        root = SimpleNamespace(getAttribute=lambda key: self.stage if key == "data-grove-audio" else None)
        self.app = SimpleNamespace(audio_available=True, modern_ui=SimpleNamespace(ready=True, root=root))

    def handover(self, stage):
        self.stage = stage
        self.env["sync_browser_mix"](self.app)
        return [c.gain for c in self.channels]

    def test_warmup_and_repeated_frames_restore_exact_original_gains(self):
        self.app.modern_ui.ready = False
        self.assertEqual(self.handover("warming"), [0.0]*4)
        self.app.modern_ui.ready = True
        for _ in range(4):
            self.assertEqual(self.handover("on"), [0.0]*4)
        self.assertEqual(self.handover(None), self.levels)
        self.channels[1].gain = 0.3
        self.assertEqual(self.handover("on"), [0.0]*4)
        self.app.modern_ui.ready = False
        self.assertEqual(self.handover("on"), [0.21, 0.3, 0.0, 0.83])

    def test_unavailable_audio_and_native_mode_do_not_change_the_mix(self):
        self.app.audio_available = False
        self.assertEqual(self.handover("on"), self.levels)
        self.app.audio_available = True
        self.env["browser_document"] = None
        self.assertEqual(self.handover("warming"), self.levels)

    def test_partial_handover_is_rolled_back_and_not_retried(self):
        class ReadOnly:
            @property
            def gain(self):
                return 0.6
        self.channels[1] = ReadOnly()
        self.assertEqual(self.handover("on"), self.levels)
        self.assertTrue(self.app._mix_unavailable)
        self.channels[1] = SimpleNamespace(gain=0.6)
        self.assertEqual(self.handover("on"), self.levels)
