import random
import unittest
from timed_chain import TimedChain
from shiritori import ShiritoriRound
from game_logic import NumberTapRound, BattleRound


class TimedChainTests(unittest.TestCase):
    @staticmethod
    def twelve_card_round(mode='solo'):
        now = [0.0]
        game = ShiritoriRound(total=12, mode=mode, clock=lambda: now[0], rng=random.Random(7))
        # Six reorderable legal loops provide a certified route and a different
        # fully legal route without relying on the canonical opening witness.
        kana = 'いうえおかき'
        game.cards = [(f'loop-{n}-{side}', '絵', (f'{"あ" if side == 0 else k}{k if side == 0 else "あ"}',))
                      for n, k in enumerate(kana) for side in (0, 1)]
        game.stock = []
        game.required, game.last_word, game.phase = 'あ', 'は', 'playing'
        game.deadline = 999
        return game, now

    def test_windows_boundary_bonus_and_tiers(self):
        chain = TimedChain()
        for n in range(1, 12):
            self.assertEqual(chain.hit('you', n * .1), n)
            self.assertAlmostEqual(chain.players['you']['window'], max(1.2, 4.5-.45*(n-1)))
        self.assertEqual(chain.snapshot(1.1)['you']['tier'], 3)
        self.assertEqual(chain.players['you']['bonus'], 5500)
        chain.hit('you', 2.3)
        self.assertEqual(chain.players['you']['count'], 1)
        self.assertEqual(chain.players['you']['best'], 11)

    def test_turn_wait_and_pause_are_not_play_time(self):
        c = TimedChain()
        c.hit('you', 0)
        c.sync(1, ('cpu',))
        c.sync(100, ())
        c.sync(200, ('you',))
        self.assertAlmostEqual(c.players['you']['remaining'], 3.5)
        c.hit('you', 201)
        self.assertEqual(c.players['you']['count'], 2)
        c.miss('you')
        self.assertEqual(c.players['you']['count'], 0)

    def test_numbers_all_ranges_and_orders_pause_and_reset(self):
        for total in (10,20,30,40):
            for mode in ('ordered','random'):
                now = [0.]
                g = NumberTapRound(max_number=total,clock=lambda:now[0])
                g.start(mode)
                g.tap(g.current_target)
                now[0] = 1
                g.pause()
                now[0] = 100
                g.resume()
                g.tap(g.current_target)
                self.assertEqual(g.chain.players['you']['count'], 2)
                g.tap(None)
                self.assertEqual(g.chain.players['you']['count'], 2)
                now[0] += 5
                g.tap(g.current_target)
                self.assertEqual(g.chain.players['you']['count'], 1)
                g.tap(-1)
                self.assertEqual(g.chain.players['you']['count'], 0)
                g.start(mode)
                self.assertEqual(g.chain.players['you']['best'], 0)

    def test_number_cpu_uses_same_rules_and_steals_break_chains(self):
        now = [0.]
        g = BattleRound(clock=lambda:now[0],difficulty='hard')
        g.start()
        g.tap(g.current_target)
        now[0]=g.cpu_at
        g.update_cpu()
        self.assertEqual(g.chain.players['you']['count'], 0)
        now[0]=g.cpu_at
        g.update_cpu()
        self.assertEqual(g.chain.players['cpu']['count'], 2)
        g.tap(g.current_target)
        self.assertEqual(g.chain.players['cpu']['count'], 0)
        self.assertEqual(g.player_points+g.cpu_points,g.completed_count)

    def test_shiritori_all_counts_modes_keep_routes_and_award_immediately(self):
        for total in (12,24,36,48):
            for mode in ('solo','battle'):
                now=[0.]
                g=ShiritoriRound(total=total,mode=mode,clock=lambda:now[0],rng=random.Random(7))
                g.start()
                for _ in range(total):
                    move=g.chain_advice()[0]
                    now[0]+=.1
                    g.take(*move)
                self.assertEqual(g.phase,'finished')
                self.assertTrue(g.snapshot()['perfect'], (total, mode))
                self.assertEqual(g.chain.players['you']['best'], total)
                if mode == 'battle':
                    self.assertEqual(g.chain.players['cpu']['best'], 0)
                self.assertEqual(len(g.discoveries), total)

    def test_shiritori_real_cpu_turn_pause_and_wrong_input(self):
        now=[0.]
        g=ShiritoriRound(mode='battle',clock=lambda:now[0],rng=random.Random(7))
        g.start()
        g.rng.random = lambda: 0.0
        now[0] += .1
        g.command('card', g.chain_advice()[0][0])
        now[0] += 4.6
        g.update()
        self.assertEqual(g.turn, 'cpu')
        for _ in range(3):
            now[0]+=2.2
            g.update()
        self.assertEqual(g.chain.players['cpu']['best'],3)
        self.assertEqual(g.turn, 'you')
        for _ in range(3):
            now[0] += .1
            g.command('card', g.chain_advice()[0][0])
        self.assertEqual(g.chain.players['you']['count'],3)
        g.command('pause')
        remaining=g.snapshot()['chain']['you']['remaining']
        now[0]+=100
        self.assertEqual(g.snapshot()['chain']['you']['remaining'],remaining)
        g.command('resume')
        legal={i for i,_ in g.moves()}
        wrong=next(i for i in range(len(g.cards)) if i not in g.used and i not in legal)
        g.command('card',wrong)
        self.assertEqual(g.chain.players['you']['count'],0)
        g.command('pause')
        g.command('restart')
        self.assertEqual(g.chain.players['cpu']['best'],0)

    def test_rush_fever_threshold_pause_timeout_miss_and_legal_answer(self):
        for mode in ('solo', 'battle'):
            g, now = self.twelve_card_round(mode)
            for index in range(6):
                now[0] += .1
                g.command('card', index)
            self.assertEqual(g.snapshot()['chain']['you']['tier'], 2)
            now[0] += .1
            g.command('card', 6)
            self.assertEqual(g.snapshot()['chain']['you']['tier'], 3)
            g.command('pause')
            remaining = g.snapshot()['chain']['you']['remaining']
            now[0] += 100
            self.assertEqual(g.snapshot()['chain']['you']['remaining'], remaining)
            self.assertEqual(g.snapshot()['chain']['you']['tier'], 3)
            g.command('resume')
            now[0] += .1
            g.command('card', 7)
            self.assertEqual(len(g.history), 8, 'FEVER does not block a legal next card')
            self.assertEqual(g.snapshot()['chain']['you']['tier'], 3)
            g.command('card', 9)  # Requires あ, not か: a real miss.
            self.assertEqual(g.snapshot()['chain']['you']['tier'], 0)
            if mode == 'battle':
                self.assertEqual(g.turn, 'cpu')
                g.rng.random = lambda: 1.0
                now[0] = g.cpu_due
                g.update()
                self.assertEqual(g.turn, 'you')
            for _ in range(4):
                if g.phase != 'playing':
                    break
                now[0] += .1
                g.command('card', g.moves()[0][0])
            self.assertEqual(g.phase, 'finished')
            self.assertTrue(g.snapshot()['perfect'])

            g, now = self.twelve_card_round(mode)
            for index in range(7):
                now[0] += .1
                g.command('card', index)
            now[0] += 2.0
            g.update()
            self.assertEqual(g.snapshot()['chain']['you']['tier'], 0)

        g, now = self.twelve_card_round('solo')
        for index in range(7):
            now[0] += .1
            g.command('card', index)
        g.phase = 'blocked'  # The blocked rescue path explicitly breaks a chain.
        g.command('relink')
        self.assertEqual(g.snapshot()['chain']['you']['tier'], 0)

    def test_perfect_requires_actual_complete_legal_play_not_certificate(self):
        for mode in ('solo', 'battle'):
            g, now = self.twelve_card_round(mode)
            g.perfect_route = tuple(reversed(range(12)))  # Intentionally unrelated.
            for index in (2, 3, 0, 1, 4, 5, 6, 7, 8, 9, 10):
                now[0] += .1
                g.command('card', index)
            self.assertFalse(g.snapshot()['perfect'])
            self.assertEqual(g.phase, 'playing')
            now[0] += .1
            g.command('card', 11)
            self.assertTrue(g.snapshot()['perfect'])
            self.assertEqual(len(g.history), 12)
            self.assertEqual(g.winner, g.winner_by_captures())
            g.command('start')
            self.assertFalse(g.snapshot()['perfect'], 'replay clears the previous finish')

        g, now = self.twelve_card_round('solo')
        g.command('card', 0)
        g.command('pause')
        g.command('end')
        self.assertFalse(g.snapshot()['perfect'], 'an early result is not a full clear')
