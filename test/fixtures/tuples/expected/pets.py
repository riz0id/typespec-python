from __future__ import annotations

import dataclasses
import decimal
import typing

__all__ = [
    "Dog",
    "Point",
    "Tracker",
    "Walk",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Dog:
    name: str


#: A point on the map.
type Point = tuple[float, float]


class Tracker(typing.Protocol):
    def locate(self: typing.Self, dog: Dog) -> tuple[float, float]: ...

    def move(self: typing.Self, to: tuple[float, float]) -> None: ...


@dataclasses.dataclass(frozen=True, kw_only=True)
class Walk:
    #: Where the walk starts.
    start: tuple[float, float]
    finish: tuple[float, float] | None = None
    #: TypeSpec int32: the range is not enforced.
    dog: tuple[Dog, int]
    #: TypeSpec int32: the range is not enforced.
    legs: list[tuple[str, tuple[int, int]]]
    nothing: tuple[()]
    #: TypeSpec int32: the range is not enforced.
    pair: tuple[int, str] | None
    #: TypeSpec int32: the range is not enforced.
    either: tuple[int] | str
    tag: tuple[typing.Literal["a", "b"], decimal.Decimal]
    #: TypeSpec int32: the range is not enforced.
    origin: tuple[int, int] = (0, 0)
    single: tuple[str] = ("only",)
    none: tuple[()] = ()
    price: tuple[decimal.Decimal, str] | None = (decimal.Decimal("1.5"), "GBP")
    nested: tuple[str, list[str]] = dataclasses.field(
        default_factory=lambda: ("a", ["b"])
    )
    point: tuple[float, float]
