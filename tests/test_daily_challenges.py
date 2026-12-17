"""Use the public game commands, not a separate scoring or replay engine."""
import random
import unittest
from types import SimpleNamespace
from unittest.mock import Mock

from game_logic import NumberTapRound, BattleRound
from modern_ui import ModernUI, challenge_day
from shiritori import ShiritoriRound


class DailyChallenges(unittest.TestCase):
    def test_calendar_validation(self):
        self.assertTrue(challenge_day(20280229))
        for value in (True, 0, 20270229, 20261301, 20261100, '20261217', 20261217.0, {}):
            self.assertFalse(challenge_day(value))

    def test_daily_never_replaces_a_duel_or_active_round(self):
        app = SimpleNamespace(screen='ready', game_selected=True, play_kind='battle',
                              begin_countdown=Mock())
        command = {'action': 'daily', 'value': 20261217}
        ModernUI.dispatch(app, command)
        app.play_kind = 'practice'
        ModernUI.dispatch(app, dict(command, value=False))
        app.begin_countdown.assert_not_called()
        ModernUI.dispatch(app, command)
        app.begin_countdown.assert_called_once_with('random', seed=20261217, daily=True)
        app.screen = 'playing'
        ModernUI.dispatch(app, command)
        self.assertEqual(app.begin_countdown.call_count, 1)

    def test_ghost_uses_real_elapsed_excluding_pause_and_does_not_leak_to_battle(self):
        now = [0.0]
        game = NumberTapRound(max_number=10, clock=lambda: now[0])
        game.start('random', seed=2**64-1)
        game.pause()
        now[0] += 30
        game.resume()
        for target in game.targets:
            now[0] += 0.5
            game.tap(target)
        app = SimpleNamespace(screen='finished', round=game, play_kind='practice',
                              begin_countdown=Mock(), daily=False)
        ModernUI.dispatch(app, {'action':'ghost'})
        pace = tuple(i / 2 for i in range(1, 11))
        app.begin_countdown.assert_called_once_with('random', seed=game.seed, ghost=pace, daily=False)
        other = NumberTapRound(max_number=10)
        other.start('random', seed=game.seed)
        self.assertEqual((other.board_cells, other.targets), (game.board_cells, game.targets))
        app.round = BattleRound(max_number=10)
        ModernUI.dispatch(app, {'action':'ghost'})
        self.assertEqual(app.begin_countdown.call_count, 1)

    def test_solo_choice_and_calendar_leave_future_cpu_stream_untouched(self):
        sh = ShiritoriRound(mode='solo', total=12, difficulty='hard', rng=random.Random(99))
        app = SimpleNamespace(screen='shiritori', shiritori=sh)
        before = sh.rng.getstate()
        sh.command('solo_easy', True)
        for _ in range(2):
            ModernUI.dispatch(app, {'action':'sh_daily','value':20261217})
            expected = ShiritoriRound(mode='solo', total=12, difficulty='easy', rng=random.Random(20261217))
            expected.start()
            self.assertEqual((sh.cards, sh.last_word), (expected.cards, expected.last_word))
            self.assertEqual(sh.rng.getstate(), before)
            self.assertEqual(sh.difficulty, 'hard')
            self.assertEqual(sh.limit, 12)
            sh.command('pause')
            sh.command('setup')
        sh.command('mode','battle')
        ModernUI.dispatch(app, {'action':'sh_daily','value':20261217})
        self.assertEqual(sh.phase,'intro')
        sh.command('start')
        self.assertIsNone(sh.daily)

    def test_missed_initial_only_counts_real_misses(self):
        sh = ShiritoriRound(mode='solo', total=12, rng=random.Random(10))
        sh.start()
        bad = next(i for i in range(12) if not any(i == j for j, _ in sh.moves()))
        sh.command('card', bad, expected_card_id='unused', expected_deal_id=sh.deal_id)
        self.assertEqual(sh.missed_heads, {})
        sh.command('card', bad)
        self.assertEqual(sh.missed_heads, {sh.required:1})
        sh.command('pause')
        sh.command('restart')
        self.assertEqual(sh.missed_heads, {})
