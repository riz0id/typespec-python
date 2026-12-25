from __future__ import annotations

import dataclasses
import enum
import typing

__all__ = [
    "Colour",
    "Named",
    "Page",
    "Shelf",
]


class Colour(enum.Enum):
    red = "red"
    blue = "blue"


@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[K: str, N: int = typing.Literal[3]]:
    """A page with a string key."""

    name: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Named:
    page: Page[typing.Literal["cx"], typing.Literal[3]]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Shelf:
    first: Page[typing.Literal["a"], typing.Literal[3]]
    second: Page[typing.Literal["b"], typing.Literal[5]]
    third: Page[typing.Literal["c"], typing.Literal[7]]
    colour: Page[typing.Literal["d"], typing.Literal[1]]
    none: Page[typing.Literal["e"], typing.Literal[2]]
