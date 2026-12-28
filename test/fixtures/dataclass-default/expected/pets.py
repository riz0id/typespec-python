from __future__ import annotations

import builtins
import dataclasses
import typing

__all__ = [
    "Child",
    "Failure",
    "Locked",
    "LockedChild",
    "Page",
    "Plain",
    "Shelf",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Locked:
    """Its own setting decides it, whatever the default."""

    id: str


@dataclasses.dataclass(frozen=False, kw_only=True)
class Page[T]:
    """A generic model takes the default too."""

    item: T


@dataclasses.dataclass(frozen=False, kw_only=True)
class Plain:
    """Takes the project default, which is mutable here."""

    name: str


@dataclasses.dataclass(frozen=False, kw_only=True)
class Shelf:
    page: Page[str]


@dataclasses.dataclass(frozen=False, kw_only=True)
class Child(Plain):
    """Takes the mutable setting of its base, which takes the default."""

    #: TypeSpec int32: the range is not enforced.
    age: int


@dataclasses.dataclass(eq=False, kw_only=True)
class Failure(builtins.Exception, Plain):
    """An error is never frozen, so it may extend a mutable base."""

    code: str

    __eq__ = builtins.object.__eq__
    __hash__ = builtins.object.__hash__

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(frozen=True, kw_only=True)
class LockedChild(Locked):
    """Takes the frozen setting of its base."""

    extra: str
