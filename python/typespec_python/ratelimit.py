from __future__ import annotations

import asyncio
import collections
import dataclasses
import datetime
import time
from collections.abc import Awaitable, Callable
from typing import Self

__all__: list[str] = [
    "RateLimit",
    "RateLimiter",
]


@dataclasses.dataclass(frozen=True)
class RateLimit:
    """
    A limit on how often requests are sent: at most ``limit`` in any window of
    length ``per``.

    ``RateLimit(150, per=datetime.timedelta(seconds=10))`` is 150 requests in 10 seconds, and
    ``RateLimit(1, per=datetime.timedelta(milliseconds=100))`` is one request every tenth of a second.

    :param limit: The number of requests.
    :param per: The length of the window, which is one second unless it is
        given.
    :raises ValueError: When ``limit`` is less than one, or ``per`` is not
        positive.
    """

    limit: int

    per: datetime.timedelta = dataclasses.field(
        default=datetime.timedelta(seconds=1),
        kw_only=True,
    )

    def __post_init__(self: Self) -> None:
        if self.limit < 1:
            raise ValueError(
                f"a rate limit allows at least 1 request, not {self.limit}"
            )

        if self.per <= datetime.timedelta(0):
            raise ValueError(
                f"a rate limit's window is a positive length of time, not {self.per}"
            )


@dataclasses.dataclass(kw_only=True, eq=False)
class RateLimiter:
    """
    Delays requests so that no window of a limit holds more requests than the
    limit allows.

    A request reserves the earliest time at which every limit allows one more,
    and then sleeps until it. The time is reserved without awaiting, so no
    request is sent before one that asked earlier, and a cancelled request does
    not hold the others back. A request that is cancelled, or that fails, has
    still used its turn.

    The limiter keeps the times of the last ``limit`` requests of each limit, so
    a limit of 50,000 requests a day keeps 50,000 times. It counts only the
    requests that ask it, and it is not safe to share between threads. A limiter
    with no limits never waits.

    Each limiter counts its own requests, so two limiters are equal only when
    they are the same one.

    :param limits: The limits, which all hold at once. They must not change once
        the limiter is made.
    :param clock: The time in seconds, from a clock that never goes back.
    :param sleep: Waits a number of seconds.
    """

    limits: list[RateLimit] = dataclasses.field(
        default_factory=list,
    )

    clock: Callable[[], float] = dataclasses.field(
        default=time.monotonic,
        repr=False,
    )

    sleep: Callable[[float], Awaitable[None]] = dataclasses.field(
        default=asyncio.sleep,
        repr=False,
    )

    #: The times of the last ``limit`` requests of each limit, in the order they
    #: were reserved. A time is a reading of the clock: the length of time since
    #: the clock's start.
    sent: list[collections.deque[datetime.timedelta]] = dataclasses.field(
        init=False,
        repr=False,
    )

    def __post_init__(self: Self) -> None:
        self.sent: list[collections.deque[datetime.timedelta]] = [
            collections.deque(maxlen=limit.limit) for limit in self.limits
        ]

    def earliest(self: Self, now: datetime.timedelta) -> datetime.timedelta:
        """
        The earliest time, ``now`` or later, at which every limit allows one
        more request.

        A limit allows one more when fewer than ``limit`` requests are counted,
        and otherwise ``per`` after the oldest of the last ``limit``.

        :param now: The time, as a reading of the clock.
        :returns: The time at which the next request may be sent, as a reading
            of the clock.
        :raises ValueError: When ``limits`` has changed since the limiter was
            made.
        """

        at: datetime.timedelta = now

        for limit, sent in zip(self.limits, self.sent, strict=True):
            if len(sent) == limit.limit:
                at = max(at, sent[0] + limit.per)

        return at

    def record(self: Self, at: datetime.timedelta) -> None:
        """
        Count a request that is sent at ``at`` against every limit.

        :param at: The time at which the request is sent, as a reading of the
            clock. It is :meth:`earliest` or later.
        """

        for sent in self.sent:
            sent.append(at)

    async def acquire(self: Self, *others: RateLimiter) -> None:
        """
        Wait until one more request may be sent, and count it.

        With ``others``, the request waits for one time that this limiter and
        each of them allows, and it is counted against them all. That is how a
        request of an operation with limits of its own also counts against its
        service's. The time is read from this limiter's clock.

        :param others: The other limiters that the request counts against.
        """

        now: datetime.timedelta = datetime.timedelta(seconds=self.clock())
        limiters: tuple[RateLimiter, ...] = (self, *others)
        at: datetime.timedelta = max(limiter.earliest(now) for limiter in limiters)

        for limiter in limiters:
            limiter.record(at)

        if at > now:
            await self.sleep((at - now).total_seconds())
