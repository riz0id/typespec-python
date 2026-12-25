from __future__ import annotations

import dataclasses
import datetime
import decimal
import typing

__all__ = [
    "Measures",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Measures:
    count: int
    #: TypeSpec int8: the range is not enforced.
    small: int
    #: TypeSpec float32: Python floats are 64-bit.
    ratio: float
    #: Lossy: Decimal is the supertype of every numeric type, so a value may not fit a more specific one.
    amount: decimal.Decimal
    #: Lossy: Only the UTC offset is kept, as tzinfo; the text of the original value is not.
    when: datetime.datetime
    #: Lossy: ISO durations with months or years cannot be represented.
    wait: datetime.timedelta
    day: datetime.date
    at: datetime.datetime
    raw: bytes
    flag: bool
    anything: typing.Any
