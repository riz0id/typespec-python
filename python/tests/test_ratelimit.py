"""Tests of `typespec_python.ratelimit`, with a clock that the tests move."""

from __future__ import annotations

import asyncio
import datetime
import random
import unittest

from typespec_python.ratelimit import RateLimit, RateLimiter


class Clock:
    """A clock that stays where a test puts it, and a sleep that records its delay and does not wait.

    The clock does not move during a sleep, so requests that ask one after another all ask at the same time, as
    concurrent requests do.
    """

    def __init__(self) -> None:
        self.now: float = 0.0
        self.slept: list[float] = []

    def __call__(self) -> float:
        return self.now

    async def sleep(self, seconds: float) -> None:
        self.slept.append(seconds)


def seconds(count: float) -> datetime.timedelta:
    return datetime.timedelta(seconds=count)


def limiter(clock: Clock, *limits: RateLimit) -> RateLimiter:
    return RateLimiter(limits=list(limits), clock=clock, sleep=clock.sleep)


def holds(times: list[datetime.timedelta], limit: RateLimit) -> bool:
    """Whether no window of length ``limit.per`` holds more than ``limit.limit`` of ``times``."""
    ordered = sorted(times)
    return all(
        later - earlier >= limit.per
        for earlier, later in zip(ordered, ordered[limit.limit :])
    )


class TestRateLimit(unittest.TestCase):
    def test_a_limit_is_at_least_one_request_in_a_positive_time(self) -> None:
        for limit, per in (
            (0, seconds(1)),
            (-1, seconds(1)),
            (1, seconds(0)),
            (1, seconds(-2)),
        ):
            with self.subTest(limit=limit, per=per), self.assertRaises(ValueError):
                RateLimit(limit, per=per)

    def test_the_window_is_one_second_unless_it_is_given(self) -> None:
        self.assertEqual(RateLimit(15), RateLimit(15, per=seconds(1)))

    def test_a_window_is_as_fine_as_a_microsecond(self) -> None:
        clock = Clock()
        one = limiter(clock, RateLimit(1, per=datetime.timedelta(microseconds=1)))
        self.assertEqual(one.earliest(seconds(0)), seconds(0))
        one.record(seconds(0))
        self.assertEqual(one.earliest(seconds(0)), datetime.timedelta(microseconds=1))

    def test_a_time_is_exact(self) -> None:
        """As floats of seconds, 0.2 and 0.1 add up to more than 0.3."""
        one = RateLimiter(
            limits=[RateLimit(1, per=datetime.timedelta(milliseconds=100))]
        )
        one.record(datetime.timedelta(milliseconds=200))
        self.assertEqual(one.earliest(seconds(0)), datetime.timedelta(milliseconds=300))


class TestRateLimiter(unittest.IsolatedAsyncioTestCase):
    def test_a_limiter_is_shown_by_its_limits(self) -> None:
        one = RateLimiter(limits=[RateLimit(2, per=seconds(10))])
        one.record(seconds(0))
        self.assertEqual(
            repr(one),
            "RateLimiter(limits=[RateLimit(limit=2, per=datetime.timedelta(seconds=10))])",
        )

    def test_limiters_with_the_same_limits_are_not_equal(self) -> None:
        one = RateLimiter(limits=[RateLimit(2, per=seconds(10))])
        self.assertNotEqual(one, RateLimiter(limits=[RateLimit(2, per=seconds(10))]))
        self.assertEqual(len({one, one}), 1)

    def test_limiters_do_not_share_the_default_limits(self) -> None:
        self.assertIsNot(RateLimiter().limits, RateLimiter().limits)

    def test_a_limit_added_to_a_limiter_is_an_error(self) -> None:
        one = RateLimiter(limits=[RateLimit(2, per=seconds(10))])
        one.limits.append(RateLimit(1, per=seconds(1)))
        with self.assertRaises(ValueError):
            one.earliest(seconds(0))

    async def test_requests_beyond_a_limit_wait_for_a_window(self) -> None:
        clock = Clock()
        one = limiter(clock, RateLimit(2, per=seconds(10)))
        for _ in range(5):
            await one.acquire()
        self.assertEqual(clock.slept, [10.0, 10.0, 20.0])

    async def test_every_limit_holds_at_once(self) -> None:
        clock = Clock()
        one = limiter(
            clock,
            RateLimit(2, per=seconds(1)),
            RateLimit(3, per=datetime.timedelta(minutes=1)),
        )
        for _ in range(6):
            await one.acquire()
        self.assertEqual(clock.slept, [1.0, 60.0, 60.0, 61.0])

    async def test_a_limiter_without_limits_never_waits(self) -> None:
        clock = Clock()
        one = limiter(clock)
        for _ in range(100):
            await one.acquire()
        self.assertEqual(clock.slept, [])

    async def test_only_the_rest_of_a_window_is_waited_for(self) -> None:
        clock = Clock()
        one = limiter(clock, RateLimit(1, per=seconds(5)))
        await one.acquire()
        clock.now = 3.0
        await one.acquire()
        clock.now = 10.0
        await one.acquire()
        self.assertEqual(clock.slept, [2.0])

    async def test_a_request_counts_against_the_other_limiters_too(self) -> None:
        clock = Clock()
        service = limiter(clock, RateLimit(2, per=seconds(10)))
        operation = limiter(clock, RateLimit(1, per=seconds(30)))
        await service.acquire(operation)
        await service.acquire()
        await service.acquire(operation)
        await service.acquire()
        self.assertEqual(clock.slept, [30.0, 10.0])
        self.assertEqual(list(operation.sent[0]), [seconds(30)])
        self.assertEqual(list(service.sent[0]), [seconds(30), seconds(10)])

    async def test_requests_are_sent_in_the_order_they_asked(self) -> None:
        one = RateLimiter(
            limits=[RateLimit(1, per=datetime.timedelta(milliseconds=10))]
        )
        order: list[int] = []

        async def ask(i: int) -> None:
            await one.acquire()
            order.append(i)

        await asyncio.gather(*(ask(i) for i in range(8)))
        self.assertEqual(order, list(range(8)))

    async def test_a_cancelled_request_does_not_hold_the_others(self) -> None:
        one = RateLimiter(
            limits=[RateLimit(1, per=datetime.timedelta(milliseconds=20))]
        )
        await one.acquire()
        cancelled = asyncio.create_task(one.acquire())
        after = asyncio.create_task(one.acquire())
        await asyncio.sleep(0)
        cancelled.cancel()
        await asyncio.wait_for(after, timeout=1.0)
        self.assertTrue(cancelled.cancelled())

    async def test_random_requests_never_exceed_a_limit(self) -> None:
        """A service's limiter, shared by operations with limits of their own, asked at random times."""
        rng = random.Random(7)
        for trial in range(50):
            clock = Clock()
            service = limiter(
                clock,
                *(
                    RateLimit(
                        rng.randint(1, 6), per=seconds(rng.choice([0.5, 1.0, 3.0]))
                    )
                    for _ in range(rng.randint(1, 2))
                ),
            )
            operations = [
                limiter(
                    clock,
                    RateLimit(
                        rng.randint(1, 4), per=seconds(rng.choice([1.0, 2.0, 7.0]))
                    ),
                )
                for _ in range(3)
            ]
            limiters = [service, *operations]
            sent: list[list[datetime.timedelta]] = [[] for _ in limiters]
            for _ in range(80):
                clock.now += rng.choice([0.0, 0.0, 0.1, 0.4, 2.0])
                own = rng.sample(range(1, len(limiters)), rng.randint(0, 1))
                waits = len(clock.slept)
                await service.acquire(*(limiters[i] for i in own))
                waited = clock.slept[-1] if len(clock.slept) > waits else 0.0
                for i in (0, *own):
                    sent[i].append(seconds(clock.now) + seconds(waited))
            for one, times in zip(limiters, sent):
                for limit in one.limits:
                    self.assertTrue(holds(times, limit), (trial, limit))


if __name__ == "__main__":
    unittest.main()
