from __future__ import annotations

import dataclasses
import typing

import animals

__all__ = [
    "Found",
    "FoundMany",
    "FoundOne",
    "Kennel",
    "Page",
    "Sized",
    "Store",
    "Tagged",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Tagged[K: str | int, V]:
    key: K
    value: V


@dataclasses.dataclass(frozen=True, kw_only=True)
class FoundOne[T: animals.Pet]:
    value: T


@dataclasses.dataclass(frozen=True, kw_only=True)
class FoundMany[T: animals.Pet]:
    value: list[T]


type Found[T: animals.Pet] = FoundOne[T] | FoundMany[T]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[T: animals.Pet]:
    """A page of pets."""

    items: list[T]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Sized[S: animals.Size, L: list[str]]:
    size: S
    labels: L


class Store[T: animals.Pet, K: str](typing.Protocol):
    def get(self: typing.Self, key: K) -> T: ...

    def put(self: typing.Self, key: K, pet: T) -> None: ...


@dataclasses.dataclass(frozen=True, kw_only=True)
class Kennel:
    dogs: Page[animals.Dog]
    tagged: Tagged[typing.Literal["id"], animals.Dog]
    sized: Sized[typing.Literal[animals.Size.small], list[str]]
    found: Found[animals.Dog]
