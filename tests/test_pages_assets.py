import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import textwrap
import unittest


ROOT = Path(__file__).resolve().parents[1]


class PagesAssetTests(unittest.TestCase):
    def test_site_contains_only_the_current_voice_bank(self):
        workflow = (ROOT / '.github/workflows/pages.yml').read_text(encoding='utf-8')
        prepare = workflow.split('- name: Prepare static site\n', 1)[1].split(
            '- name: Upload static site\n', 1)[0]
        script = textwrap.dedent(prepare.split('run: |\n', 1)[1])
        bash = shutil.which('bash')
        if os.name == 'nt':
            git = shutil.which('git')
            git_bash = Path(git).resolve().parents[1] / 'bin/bash.exe' if git else None
            bash = str(git_bash) if git_bash and git_bash.is_file() else None
        if not bash:
            self.skipTest('Requires Bash, as used on the Pages runner')

        voices = {f'voices/forest-v1/{side}-{cue}.wav' for side in ('you', 'cpu')
                  for cue in (*range(1, 8), 'start', 'win', 'loss', 'perfect')}
        voices.add('voices/forest-v1/you-clear.wav')
        assets = ROOT / 'assets'
        expected = {p.relative_to(assets).as_posix() for p in assets.rglob('*')
                    if p.is_file() and 'voices' not in p.relative_to(assets).parts}
        expected.update(voices | {'voices/README.md'})

        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            for p in ROOT.iterdir():
                if p.is_file() and p.suffix in ('.py', '.css', '.js', '.md', '.html'):
                    (base / p.name).touch()
            # Use filenames only. Never stage archived samples, even in this test.
            for p in assets.rglob('*'):
                if p.is_file():
                    dest = base / p.relative_to(ROOT)
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.touch()
            (base / 'assets/voices/forest-v1/unapproved.wav').touch()
            (base / 'assets/voices/backup.mp3').touch()
            subprocess.run([bash, '--noprofile', '--norc', '-eo', 'pipefail', '-c', script],
                           cwd=base, check=True)
            site = base / '_site/assets'
            actual = {p.relative_to(site).as_posix() for p in site.rglob('*') if p.is_file()}
            self.assertEqual(actual, expected)
            audio = {p.relative_to(base / '_site').as_posix()
                     for p in (base / '_site').rglob('*')
                     if p.suffix.lower() in ('.wav', '.mp3', '.ogg', '.m4a', '.flac', '.aac')}
            self.assertEqual(audio, {'assets/' + name for name in voices})
