from __future__ import annotations

import builtins
import dataclasses
import datetime
import enum
import typing

__all__ = [
    "Cat",
    "Clinic",
    "Colour",
    "Dog",
    "Missing",
    "Owner",
    "Page",
    "Pet",
    "Problem",
    "Shape",
    "ShapeName",
    "ShapePet",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Cat:
    name: str


class Colour(enum.Enum):
    red = "red"
    blue = "blue"


@dataclasses.dataclass(frozen=True, kw_only=True)
class Dog:
    name: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[T]:
    items: list[T]


@dataclasses.dataclass(eq=False, kw_only=True)
class Problem[T](builtins.Exception):
    detail: T

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


class Clinic(typing.Protocol):
    def admit(
        self: typing.Self, pet: Dog | Cat, *, note: str | None = None
    ) -> Dog | Cat: ...


@dataclasses.dataclass(frozen=True, kw_only=True)
class Owner:
    pet: Dog | Cat
    #: TypeSpec int32: the range is not enforced.
    id: str | int | None = None
    #: TypeSpec int32: the range is not enforced.
    mood: typing.Literal["happy", "sad"] | int
    colour: typing.Literal[Colour.red, "none"]
    #: TypeSpec int32: the range is not enforced.
    #: TypeSpec int64: the range is not enforced.
    count: int
    #: Lossy: ISO durations with months or years cannot be represented.
    when: datetime.timedelta | str
    pets: list[Dog | Cat]
    page: Page[Dog | Cat]


type Pet = Dog | Cat


@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapePet:
    value: Dog | Cat


@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapeName:
    """TypeSpec int32: the range is not enforced."""

    value: str | int


type Shape = ShapePet | ShapeName


@dataclasses.dataclass(eq=False, kw_only=True)
class Missing(Problem[Dog | Cat]):
    code: str
