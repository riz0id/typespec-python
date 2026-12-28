from __future__ import annotations

import dataclasses
import typing

__all__ = [
    "Dog",
    "Litter",
    "Page",
    "Pair",
    "Pet",
    "Reader",
    "Result",
    "ResultErr",
    "ResultOk",
    "Shelter",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[T = str]:
    """A page of items, of strings unless said otherwise."""

    items: list[T]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Pair[A, B = A, C = A | B | None]:
    first: A
    second: B
    third: C


@dataclasses.dataclass(frozen=True, kw_only=True)
class Pet:
    name: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class ResultOk[T, E = str]:
    value: T


@dataclasses.dataclass(frozen=True, kw_only=True)
class ResultErr[T, E = str]:
    value: E


type Result[T, E = str] = ResultOk[T, E] | ResultErr[T, E]


class Reader[T: Pet = Pet, K = typing.Literal["id", "name"]](typing.Protocol):
    def read(self: typing.Self, key: K) -> T: ...


@dataclasses.dataclass(frozen=True, kw_only=True)
class Dog(Pet):
    breed: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Litter[T: Pet = Dog]:
    pets: list[T]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Shelter:
    names: Page[str]
    #: TypeSpec int32: the range is not enforced.
    counts: Page[int]
    litter: Litter[Dog]
    pair: Pair[str, str, str | None]
    result: Result[Dog, str]
