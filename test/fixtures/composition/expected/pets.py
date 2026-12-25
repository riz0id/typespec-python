from __future__ import annotations

import dataclasses
import enum

__all__ = [
    "Address",
    "Ball",
    "Cat",
    "Colour",
    "Dog",
    "Gone",
    "Label",
    "Pair",
    "Pet",
    "UKAddress",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Address[TState]:
    state: TState
    city: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Cat:
    #: The lives left.
    #:
    #: TypeSpec int32: the range is not enforced.
    lives: int
    id: str
    name: str


class Colour(enum.Enum):
    red = "red"
    blue = "blue"


@dataclasses.dataclass(frozen=True, kw_only=True)
class Dog:
    """Copies the properties of Pet, and adds one."""

    id: str
    breed: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Gone:
    name: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Label:
    first: str
    caption: str | None = None


@dataclasses.dataclass(frozen=True, kw_only=True)
class Pair[T]:
    first: T


@dataclasses.dataclass(frozen=True, kw_only=True)
class Pet:
    id: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class UKAddress:
    """The state is removed, since it is never."""

    city: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Ball:
    radius: float = 1.5
    name: str | None = "ball"
    colour: Colour = Colour.red
    bouncy: bool = True
    owner: str | None = None
