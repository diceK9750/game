"""Regression tests for the easy solo twelve-picture deal only."""
import random
import unittest
from unittest.mock import patch

import shiritori as sh


def deal(seed, **settings):
    options = {"total": 12, "mode": "solo", "difficulty": "easy"}
    options.update(settings)
    game = sh.ShiritoriRound(rng=random.Random(seed), clock=lambda: 0, **options)
    game.start()
    return game


def alternative(game):
    """Find a witness independently of the opening filter, using the hint solver."""
    primary = game.initial_perfect_route[0].identity
    board, stock, _, seen = game.hint_state()
    for first in game.moves():
        if game.cards[first[0]][0] == primary:
            continue
        after = sh.chain_step(board, stock, seen, first)
        _, proof = sh.longest_chain_move(*after, node_budget=20000)
        if proof["perfect"]:
            return (first,) + proof["route"]
    return None


class EasySoloOpenings(unittest.TestCase):
    def play(self, game, path):
        self.assertEqual(len(path), 12)
        for i, word in path:
            card = game.cards[i][0]
            self.assertIn((i, word), game.moves())
            game.command("card", i, expected_card_id=card, expected_deal_id=game.deal_id)
            self.assertEqual((game.history[-1]["id"], game.history[-1]["word"]), (card, word))
            self.assertFalse(game.history[-1]["relinked"])
        self.assertEqual((game.phase, game.perfect, len(game.used)), ("finished", True, 12))
        self.assertEqual((game.mistakes, game.relinks, game.hints, len(game.seen)), (0, 2, 3, 13))

    def test_two_full_tap_paths_from_same_deal(self):
        for seed in range(100):
            with self.subTest(seed=seed):
                first, second = deal(seed), deal(seed)
                self.assertEqual(first.hint_state(), second.hint_state())
                self.assertEqual(first.initial_perfect_route, second.initial_perfect_route)
                slots = {card[0]: i for i, card in enumerate(first.cards)}
                self.assertEqual(len(slots), 12)
                primary = [(slots[s.identity], s.reading) for s in first.initial_perfect_route]
                other = alternative(second)
                self.assertIsNotNone(other)
                self.assertNotEqual(first.cards[primary[0][0]][0], second.cards[other[0][0]][0])
                self.play(first, primary)
                self.play(second, other)

    def test_outside_scope_never_refines(self):
        with patch.object(sh, "_easy_solo_deal", side_effect=AssertionError("out of scope")):
            for mode in ("solo", "battle"):
                for total in (12, 24, 36, 48):
                    for difficulty in ("easy", "normal", "hard"):
                        if (mode, total, difficulty) != ("solo", 12, "easy"):
                            deal(10, mode=mode, total=total, difficulty=difficulty)

    def test_keep_proven_deal_and_do_not_consume_game_rng(self):
        original = deal(0, difficulty="normal")
        self.assertEqual(deal(0).hint_state(), original.hint_state())
        for seed in (0, 10, 16, 21, 62, 97):
            self.assertEqual(deal(seed).rng.getstate(), deal(seed, difficulty="normal").rng.getstate())

    def test_cutoff_is_unknown_and_fallback_supports_two_starts(self):
        by_id = {c[0]: c for c in sh.CARDS}
        ring = [(k, by_id[k][2][0]) for k in sh.PERFECT_RING[:12]]
        self.assertIsNone(sh._second_opening(ring, "トースト", by_id, budget=0))
        with patch.object(sh, "_second_opening", return_value=None), \
                patch.object(sh, "starting_route", return_value=None) as start:
            game = deal(10)
            self.assertEqual(start.call_count, 7)
        self.assertEqual([(s.identity, s.reading) for s in game.initial_perfect_route], ring)
        other = alternative(game)
        self.assertIsNotNone(other)
        self.play(game, other)
