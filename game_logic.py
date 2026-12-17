"""Pyxelに依存しないNUMBER RUSHのゲーム進行ロジック。"""

from __future__ import annotations

import random
import time
from timed_chain import TimedChain
from collections.abc import Callable


BOARD_CELL_COUNT = 40


def correct_points(streak: int) -> int:
    """正解1回分の得点。連続正解ボーナスは200点を上限にする。"""
    if streak < 1:
        raise ValueError("streak must be at least 1")
    return 100 + min(streak * 10, 200)


def music_stage_for_progress(completed: int, *, max_number: int = 40) -> int:
    """発見数に応じてBGMの厚みを0～2の段階で返す。"""
    if max_number < 1:
        raise ValueError("max_number must be at least 1")
    if not 0 <= completed <= max_number:
        raise ValueError("completed must be within the round")
    stage_two_at = (3 * max_number + 3) // 4
    stage_one_at = (max_number + 1) // 2
    if completed >= stage_two_at:
        return 2
    if completed >= stage_one_at:
        return 1
    return 0


class NumberTapRound:
    """1から指定した最大値までを順番に押す1ラウンドを管理する。"""

    GENERATOR_VERSION = 1

    def __init__(
        self,
        *,
        max_number: int = 40,
        rng: random.Random | None = None,
        clock: Callable[[], float] = time.perf_counter,
    ) -> None:
        if type(max_number) is not int or not 1 <= max_number <= BOARD_CELL_COUNT:
            raise ValueError(
                f"max_number must be between 1 and {BOARD_CELL_COUNT}"
            )
        self.max_number = max_number
        self._external_rng = rng
        self.seed: int | None = None
        self.history: list[dict] = []
        self.ready_at = 0.0
        self.target_mistakes = 0
        self._clock = clock
        self.mode = "ordered"
        self.numbers: list[int] = []
        self.board_cells: list[int | None] = []
        self.targets: list[int] = []
        self.target_index = 0
        self.found_numbers: set[int] = set()
        self.mistakes = 0
        self.started_at: float | None = None
        self.finished_at: float | None = None
        self.paused_at: float | None = None
        self.total_paused = 0.0
        self.chain = TimedChain()

    @property
    def is_playing(self) -> bool:
        return self.started_at is not None and self.finished_at is None

    @property
    def is_finished(self) -> bool:
        return self.finished_at is not None

    @property
    def is_paused(self) -> bool:
        return self.paused_at is not None

    @property
    def current_target(self) -> int | None:
        """現在探す数字。開始前とクリア後はNone。"""
        if not self.is_playing:
            return None
        return self.targets[self.target_index]

    @property
    def next_number(self) -> int:
        """旧UIとの互換用。現在のお題、未開始時は1、終了時は最大値+1。"""
        if self.is_finished:
            return self.max_number + 1
        return self.current_target or 1

    @property
    def completed_count(self) -> int:
        return len(self.found_numbers)

    def start(self, mode: str = "ordered", *, seed: int | None = None) -> None:
        """盤面とお題を並べ替えて、新しいラウンドの計測を開始する。"""
        if mode not in {"ordered", "random"}:
            raise ValueError("mode must be 'ordered' or 'random'")

        # Keep injected RNG streams intact. Normal rounds can be replayed with
        # the same Python RNG, generator version, settings and per-round seed.
        if seed is not None and (type(seed) is not int or self._external_rng is not None):
            raise ValueError("seed must be an integer and cannot be combined with rng")
        rng = self._external_rng
        if rng is None:
            if seed is None:
                seed = random.SystemRandom().getrandbits(64)
            rng = random.Random(seed)

        expected = list(range(1, self.max_number + 1))
        board_cells = expected + [None] * (BOARD_CELL_COUNT - self.max_number)
        rng.shuffle(board_cells)
        numbers = [number for number in board_cells if number is not None]
        targets = expected.copy()
        if mode == "random":
            rng.shuffle(targets)
            if self.max_number > 1 and targets == expected:
                targets = targets[1:] + targets[:1]
        if (len(board_cells) != BOARD_CELL_COUNT
                or any(type(n) is not int for n in numbers + targets)
                or sorted(numbers) != expected or sorted(targets) != expected):
            raise ValueError("invalid number board or target order")

        self.mode, self.seed, self._rng = mode, seed, rng
        self.board_cells, self.numbers, self.targets = board_cells, numbers, targets
        self.history = []
        self.ready_at = 0.0
        self.target_mistakes = 0
        self.target_index = 0
        self.found_numbers = set()
        self.mistakes = 0
        self.finished_at = None
        self.paused_at = None
        self.total_paused = 0.0
        self.started_at = self._clock()
        self.chain = TimedChain(0.0, ('you', 'cpu'))

    def tap(self, number: int | None) -> str:
        """押された数字を判定し、判定結果を文字列で返す。"""
        if not self.is_playing or self.is_paused:
            return "inactive"

        if type(number) is not int or number in self.found_numbers:
            return "empty"

        if number != self.current_target:
            self._miss()
            return "wrong"
        return self._claim("you")

    def _miss(self) -> None:
        self.mistakes += 1
        self.target_mistakes += 1
        self.chain.miss('you')

    def _claim(self, owner: str) -> str:
        return self._record_claim(owner, break_other=False)

    def _record_claim(self, owner: str, *, break_other: bool) -> str:
        """Use the same hit and duration for the chain, history and feedback."""
        number = self.current_target
        now = self.elapsed()
        self.chain.hit(owner, now, break_other=break_other)
        self.history.append({"number": number, "owner": owner,
                             "seconds": max(0.0, now - self.ready_at),
                             "mistakes": self.target_mistakes})
        self.ready_at = now
        self.target_mistakes = 0
        self.found_numbers.add(number)
        self.target_index += 1
        if self.target_index == self.max_number:
            self.finished_at = self._clock()
            return "finished"

        return "correct"

    def pause(self) -> None:
        """進行中のラウンドだけを一時停止する。"""
        if self.is_playing and not self.is_paused:
            self.paused_at = self._clock()

    def resume(self) -> None:
        """一時停止時間を計測対象から除外して再開する。"""
        if self.paused_at is not None:
            self.total_paused += max(0.0, self._clock() - self.paused_at)
            self.paused_at = None

    def elapsed(self) -> float:
        """開始から現在またはクリアまでの経過秒数を返す。"""
        if self.started_at is None:
            return 0.0
        if self.finished_at is not None:
            end = self.finished_at
        elif self.paused_at is not None:
            end = self.paused_at
        else:
            end = self._clock()
        return max(0.0, end - self.started_at - self.total_paused)


class BattleRound(NumberTapRound):
    """同じお題を取り合う対戦。CPUの期限は入力と独立して抽選する。"""

    SPEEDS = {"easy": (4.0, 6.0), "normal": (2.4, 4.2), "hard": (1.3, 2.6)}

    def __init__(self, *, difficulty="normal", **kwargs):
        super().__init__(**kwargs)
        if difficulty not in self.SPEEDS:
            raise ValueError("unknown difficulty")
        self.difficulty = difficulty
        self.owners = {}
        self.player_points = self.cpu_points = 0
        self.response_times = []
        self.cpu_at = 0.0
        self.last_owner = None
        self.last_number = None

    @property
    def goal(self):
        return (self.max_number * 3 + 4) // 5

    @property
    def won(self):
        return self.player_points >= self.goal

    @property
    def is_perfect(self):
        """Only a completed, error-free sweep earns the special award."""
        return (self.is_finished and self.player_points == self.max_number
                and self.cpu_points == 0 and self.mistakes == 0)

    @property
    def special_bonus(self):
        # Separate from duel points: never changes the winner or victory line.
        return self.max_number * 100 if self.is_perfect else 0

    def start(self, mode="random", *, seed=None):
        super().start(mode, seed=seed)
        self.owners = {}
        self.player_points = self.cpu_points = 0
        self.response_times = []
        self.last_owner = self.last_number = None
        self._schedule()

    def _schedule(self):
        # Feedback is visual only: the next target is playable immediately.
        self.ready_at = self.elapsed()
        low, high = self.SPEEDS[self.difficulty]
        self.cpu_at = self.ready_at + self._rng.uniform(low, high)
        self.search_cells = [i for i, n in enumerate(self.board_cells)
                             if n is not None and n not in self.found_numbers]
        self._rng.shuffle(self.search_cells)

    @property
    def cpu_cursor(self):
        """Adjacent visual search ending on the answer; never changes deadlines."""
        if not self.is_playing:
            return None
        snake = [row * 8 + col for row in range(5)
                 for col in (range(8) if row % 2 == 0 else range(7, -1, -1))]
        cycle = snake + snake[1:-1][::-1]
        target = self.board_cells.index(self.current_target)
        progress = max(0, (self.elapsed() - self.ready_at) / max(.01, self.cpu_at - self.ready_at))
        step = min(8, int(progress * 9))
        return cycle[(len(cycle) + snake.index(target) - 8 + step) % len(cycle)]

    @property
    def points_needed(self):
        return max(0, self.goal - self.player_points)

    @property
    def can_still_win(self):
        return self.points_needed <= self.max_number - self.completed_count

    @property
    def last_response(self):
        return self.response_times[-1] if self.last_owner == "you" and self.response_times else None

    def _claim(self, owner):
        number = self.current_target
        result = self._record_claim(owner, break_other=True)
        self.owners[number] = owner
        self.last_owner, self.last_number = owner, number
        if owner == "you":
            self.player_points += 1
            self.response_times.append(self.history[-1]["seconds"])
        else:
            self.cpu_points += 1
        if not self.is_finished:
            self._schedule()
        return result

    def _miss(self):
        super()._miss()
        # One small penalty per target. Repeated misses cannot snowball.
        if self.target_mistakes == 1:
            now = self.elapsed()
            self.cpu_at = min(self.cpu_at, max(now + 0.25, self.cpu_at - 0.3))

    def update_cpu(self):
        if (self.is_playing and not self.is_paused
                and self.elapsed() >= self.cpu_at):
            self._claim("cpu")
            return self.last_number
        return None
