import hashlib
from pathlib import Path
import struct
import unittest
import wave


class VoiceAssetTests(unittest.TestCase):
    def test_all_callouts_are_distinct_short_non_silent_pcm(self):
        hashes = set()
        for owner in ('you', 'cpu'):
            for level in range(1, 8):
                path = Path(__file__).resolve().parents[1] / 'assets' / 'voices' / 'cute-v2' / f'{owner}-{level}.wav'
                with wave.open(str(path), 'rb') as wav:
                    self.assertEqual(wav.getsampwidth(), 2)
                    self.assertEqual(wav.getnchannels(), 1)
                    duration = wav.getnframes() / wav.getframerate()
                    self.assertGreater(duration, .2)
                    self.assertLess(duration, 2)
                    pcm = wav.readframes(wav.getnframes())
                    samples = struct.unpack(f'<{len(pcm)//2}h', pcm)
                    self.assertGreater(max(map(abs, samples)), 1000)
                    self.assertLess(max(map(abs, samples)), 32767)
                    hashes.add(hashlib.sha256(pcm).digest())
        self.assertEqual(len(hashes), 14)

    def test_forest_bank_is_distinct_short_pcm_with_headroom(self):
        root = Path(__file__).resolve().parents[1] / 'assets' / 'voices' / 'forest-v1'
        keys = {f'{owner}-{i}' for owner in ('you', 'cpu')
                for i in (*range(1, 8), 'win', 'loss', 'perfect', 'start')} | {'you-clear'}
        self.assertEqual({p.stem for p in root.glob('*.wav')}, keys)
        hashes, levels = set(), []
        for key in keys:
            with wave.open(str(root / (key + '.wav')), 'rb') as wav:
                self.assertEqual(wav.getparams()[:3], (1, 2, 22050))
                self.assertTrue(.25 < wav.getnframes() / 22050 < 1.35)
                pcm = wav.readframes(wav.getnframes())
            hashes.add(hashlib.sha256(pcm).digest())
            samples = struct.unpack(f'<{len(pcm)//2}h', pcm)
            self.assertTrue(1000 < max(map(abs, samples)) < .64 * 32768)
            active = [i for i, v in enumerate(samples) if abs(v) >= .003 * 32768]
            span = samples[active[0]:active[-1]+1]
            levels.append((sum(v*v for v in span) / len(span)) ** .5)
            self.assertLess(max(abs(samples[0]), abs(samples[-1])), 2)
        self.assertEqual(len(hashes), len(keys))
        self.assertLess(max(levels) / min(levels), 1.05)
