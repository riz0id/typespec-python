from __future__ import annotations

import builtins
import dataclasses
import decimal
import typing

__all__ = [
    "Price",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Price:
    #: Lossy: Python float is 64-bit, so a value with more digits, or a larger one, may not be exact.
    amount: float
    #: Lossy: Python float is 64-bit, so a value with more digits, or a larger one, may not be exact.
    discount: float = 0
    #: Lossy: Python float is 64-bit, so a value with more digits, or a larger one, may not be exact.
    tax: float = 1.5
    fee: decimal.Decimal = decimal.Decimal("2.5")

    def __post_init__(self: typing.Self) -> None:
        if self.discount < 0:
            raise builtins.ValueError(
                f"discount must be at least 0, got {self.discount!r}"
            )
