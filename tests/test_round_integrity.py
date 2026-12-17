import random
import unittest

from game_logic import NumberTapRound, BattleRound
from shiritori import ShiritoriRound, chain_moves, chain_step, longest_chain_move


class NumberIntegrityTests(unittest.TestCase):
    def test_invalid_types_cannot_claim_one_or_reset_chain(self):
        for cls in (NumberTapRound, BattleRound):
            for bad in (True, 1.0, '1', {}, []):
                with self.subTest(cls=cls, bad=bad):
                    r = cls(max_number=10)
                    r.start('ordered')
                    self.assertEqual(r.tap(bad), 'empty')
                    self.assertEqual((r.completed_count, r.mistakes), (0, 0))
                    self.assertEqual(r.tap(1), 'correct')
                    self.assertEqual(r.tap(1), 'empty')
                    self.assertEqual((r.completed_count, r.mistakes), (1, 0))
                    self.assertEqual(r.chain.players['you']['count'], 1)
        for invalid in (True, 10.0):
            with self.assertRaises(ValueError):
                NumberTapRound(max_number=invalid)

    def test_replay_preserves_board_targets_and_cpu_draws(self):
        for cls in (NumberTapRound, BattleRound):
            for size in (10, 20, 30, 40):
                for mode in ('random', 'ordered'):
                    r = cls(max_number=size, clock=lambda: 0)
                    r.start(mode)
                    self.assertIs(type(r.seed), int)
                    self.assertEqual(r.GENERATOR_VERSION, 1)
                    copy = cls(max_number=size, clock=lambda: 0)
                    copy.start(mode, seed=r.seed)
                    self.assertEqual(copy.board_cells, r.board_cells)
                    self.assertEqual(copy.targets, r.targets)
                    for n in r.targets:
                        if cls is BattleRound:
                            self.assertEqual(copy.cpu_at, r.cpu_at)
                        copy.tap(n)
                        r.tap(n)
                    self.assertEqual(r.board_cells, copy.board_cells)
                    self.assertEqual(copy.history, r.history)

    def test_injected_rng_unchanged_and_zero_seed_valid(self):
        a = NumberTapRound(rng=random.Random(0))
        a.start('random')
        b = NumberTapRound()
        b.start('random', seed=0)
        self.assertEqual(b.seed, 0)
        self.assertIsNone(a.seed)
        self.assertEqual((a.board_cells, a.targets), (b.board_cells, b.targets))
        with self.assertRaises(ValueError):
            a.start(seed=7)
        with self.assertRaises(ValueError):
            b.start(seed=True)

    def test_practice_history_excludes_pause_misses_and_duplicates_from_hits(self):
        now = [0.0]
        r = NumberTapRound(max_number=2, clock=lambda: now[0])
        r.start()
        r.tap(2)
        now[0] = 0.5
        r.tap(1)
        r.tap(1)
        now[0] = 1
        r.pause()
        now[0] = 101
        r.resume()
        now[0] = 102
        r.tap(2)
        self.assertEqual(r.history, [
            {'number': 1, 'owner': 'you', 'seconds': .5, 'mistakes': 1},
            {'number': 2, 'owner': 'you', 'seconds': 1.5, 'mistakes': 0}])
        self.assertEqual(r.chain.players['you']['best'], 2)
        self.assertEqual(r.mistakes, 1)
        r.start()
        self.assertEqual(r.history, [])

    def test_battle_feedback_and_history_use_one_clock_sample_per_hit(self):
        ticks = iter(i / 1000 for i in range(100))
        r = BattleRound(max_number=2, clock=lambda: next(ticks), rng=random.Random(7))
        r.start('ordered')
        r.tap(1)
        self.assertEqual(r.last_response, r.history[0]['seconds'])
        self.assertEqual(r.tap(1), 'empty')
        self.assertEqual(r.tap(2), 'finished')
        self.assertEqual(r.response_times, [entry['seconds'] for entry in r.history])
        self.assertEqual((len(r.history), r.player_points, r.cpu_points), (2, 2, 0))

    def test_cpu_boundary_preserves_order_without_double_award(self):
        for diff in BattleRound.SPEEDS:
            now = [0.0]
            r = BattleRound(max_number=3, clock=lambda: now[0], difficulty=diff)
            r.start('ordered', seed=1)
            now[0] = r.cpu_at - .00001
            self.assertIsNone(r.update_cpu())
            now[0] = r.cpu_at
            self.assertEqual(r.tap(1), 'correct')
            self.assertIsNone(r.update_cpu())
            now[0] = r.cpu_at + .00001
            self.assertEqual(r.update_cpu(), 2)
            self.assertEqual(r.tap(2), 'empty')
            self.assertEqual(r.tap(3), 'finished')
            self.assertIsNone(r.update_cpu())
            self.assertEqual([h['owner'] for h in r.history], ['you', 'cpu', 'you'])
            self.assertEqual((r.player_points, r.cpu_points, r.mistakes), (2, 1, 0))
            self.assertEqual(r.chain.players['you']['count'], 1)

    def test_invalid_shuffle_cannot_replace_a_playable_board(self):
        class Broken(random.Random):
            break_shuffle = False

            def shuffle(self, values):
                if self.break_shuffle:
                    values[0] = values[1]
                else:
                    super().shuffle(values)
        rng = Broken(2)
        r = NumberTapRound(rng=rng)
        r.start('ordered')
        before = (r.board_cells[:], r.targets[:], r.mode, r.started_at)
        rng.break_shuffle = True
        with self.assertRaises(ValueError):
            r.start('random')
        self.assertEqual((r.board_cells, r.targets, r.mode, r.started_at), before)

    def test_board_damage_is_detected_before_play(self):
        class InvalidShuffle(random.Random):
            def shuffle(self, values):
                if len(values) == damage_length:
                    damage(values)
        for damage_length in (10, 40):
            for damage in (lambda a: a.pop(), lambda a: a.__setitem__(1, None),
                           lambda a: a.__setitem__(0, True), lambda a: a.__setitem__(0, 11)):
                r = NumberTapRound(max_number=10, rng=InvalidShuffle(0))
                with self.assertRaises(ValueError):
                    r.start('random')
                self.assertFalse(r.is_playing)
                self.assertEqual((r.board_cells, r.targets), ([], []))


class ChainBoundTests(unittest.TestCase):
    def test_tiny_budget_keeps_a_legal_witness_and_never_claims_dead_end(self):
        board = tuple((str(i), '', ('あ' + 'い' * i + 'あ',)) for i in range(12))
        for limit in (0, 1, 2, 10, 12, 24):
            move, plan = longest_chain_move(board, [], 'あ', set(), node_budget=limit)
            self.assertLessEqual(plan['nodes'], limit)
            self.assertFalse(plan['perfect'])
            self.assertFalse(plan['exact'])
            self.assertEqual(move, plan['route'][0])
            state = (board, (), 'あ', frozenset())
            for step in plan['route']:
                self.assertIn(step, chain_moves(state[0], state[2], state[3]))
                state = chain_step(state[0], state[1], state[3], step)

    def test_zero_budget_can_only_certify_a_final_move_or_an_empty_options_list(self):
        one = ('one', '', ('コンマ',))
        move, plan = longest_chain_move([one], [], 'こ', set(), node_budget=0)
        self.assertEqual(move, (0, 'コンマ'))
        self.assertEqual((plan['length'], plan['perfect'], plan['exact'], plan['nodes']),
                         (1, True, True, 0))
        _, plan = longest_chain_move([one], [one], 'こ', set(), node_budget=0)
        self.assertFalse(plan['perfect'] or plan['exact'])
        move, plan = longest_chain_move([one], [], 'こ', {'こんま'}, node_budget=0)
        self.assertIsNone(move)
        self.assertEqual((plan['length'], plan['perfect'], plan['exact'], plan['nodes']),
                         (0, False, True, 0))

    def test_kana_equivalence_survives_lookahead_and_stock_rescue(self):
        board = (('start', '', ('ギター',)), ('used', '', ('たご',)))
        stock = (('end', '', ('たん',)), ('link', '', ('タコ',)))
        seen = frozenset({'タコ\u3099'})
        move, plan = longest_chain_move(board, stock, 'き\u3099', seen)
        self.assertEqual(move, (0, 'ギター'))
        self.assertEqual(plan['route'], (move, (0, 'タコ')))
        self.assertEqual(chain_step(board, stock, seen, move)[0][0][0], 'link')
        self.assertEqual(seen, frozenset({'タコ\u3099'}))

    def test_paid_hint_matches_current_state_after_deviation(self):
        g = ShiritoriRound(total=48, mode='solo', rng=random.Random(4), clock=lambda: 0)
        g.start()
        other = next(m for m in g.moves() if m != g.cached_perfect_move())
        g.command('card', other[0])
        g.command('hint')
        before = g.hint_state()
        move, plan = g.chain_advice()
        self.assertEqual(move[0], g.hint)
        self.assertIn(move, g.moves())
        g.command('hint')
        self.assertEqual((g.hints, g.hint_state()), (2, before))
        g.command('card', g.hint)
        self.assertEqual(g.history[-1]['word'], move[1])
        self.assertLessEqual(plan['nodes'], 4096)
