from __future__ import annotations

import dataclasses
import decimal
import enum

__all__ = [
    "Box",
    "Colour",
    "Shelf",
    "Size",
]


class Colour(enum.Enum):
    red = "red"
    blue = "blue"


@dataclasses.dataclass(frozen=True, kw_only=True)
class Size:
    width: int
    height: int | None = None


@dataclasses.dataclass(frozen=False, kw_only=True)
class Box:
    size: Size = dataclasses.field(default_factory=lambda: Size(width=2))


@dataclasses.dataclass(frozen=True, kw_only=True)
class Shelf:
    tags: list[str] = dataclasses.field(default_factory=lambda: ["a", "b"])
    empty: list[str] = dataclasses.field(default_factory=list)
    labels: dict[str, str] = dataclasses.field(default_factory=lambda: {"top": "x"})
    size: Size = dataclasses.field(default_factory=lambda: Size(width=1))
    colours: list[Colour] = dataclasses.field(default_factory=lambda: [Colour.red])
    prices: list[decimal.Decimal] = dataclasses.field(
        default_factory=lambda: [decimal.Decimal("1.5")]
    )
    tokens: list[str] = dataclasses.field(default_factory=lambda: ["t"], repr=False)
