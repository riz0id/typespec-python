from __future__ import annotations

import dataclasses

__all__ = [
    "Animal",
    "Cat",
    "Dog",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Animal:
    name: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Cat:
    name: str
    #: TypeSpec int8: the range is not enforced.
    lives: int


@dataclasses.dataclass(frozen=True, kw_only=True)
class Dog(Animal):
    breed: str
