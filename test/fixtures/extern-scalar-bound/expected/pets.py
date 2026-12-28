from __future__ import annotations

import builtins
import dataclasses
import typing

import acme_models.money

__all__ = [
    "Order",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Order:
    total: acme_models.money.Cents

    def __post_init__(self: typing.Self) -> None:
        if self.total < 0:
            raise builtins.ValueError(f"total must be at least 0, got {self.total!r}")
