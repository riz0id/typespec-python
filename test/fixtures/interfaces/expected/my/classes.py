from __future__ import annotations

import typing

__all__ = [
    "Nullary",
    "ReadWrite",
    "Semigroup",
]


class Nullary(typing.Protocol):
    def nullary(self) -> str: ...


class ReadWrite[T](typing.Protocol):
    def read(self, id: str, *, limit: int | None = None) -> T:
        """limit: TypeSpec int32: the range is not enforced."""

    def write(self, value: T) -> None: ...


class Semigroup[A](typing.Protocol):
    """The 'Semigroup' interface."""

    def join(self, x: A, y: A) -> A:
        """The join operation on A."""
