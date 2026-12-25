from __future__ import annotations

import dataclasses

__all__ = [
    "Cat",
    "Dog",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Cat:
    """Quotes \"\"\" and backslash \\ survive."""

    name: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Dog:
    """A dog, from a doc comment."""

    #: The dog's name.
    #: It has two lines.
    name: str
    breed: str
