from __future__ import annotations

import typing

__all__ = [
    "Nullary",
    "ReadWrite",
    "Semigroup",
]


class Nullary(typing.Protocol):
    def nullary(self: typing.Self) -> str: ...


class ReadWrite[T](typing.Protocol):
    def read(self: typing.Self, id: str, *, limit: int | None = None) -> T:
        """limit: TypeSpec int32: the range is not enforced."""

    def write(self: typing.Self, value: T) -> None: ...


class Semigroup[A](typing.Protocol):
    """The 'Semigroup' interface."""

    def join(self: typing.Self, x: A, y: A) -> A:
        """The join operation on A."""
