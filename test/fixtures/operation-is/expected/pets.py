from __future__ import annotations

import dataclasses
import typing

__all__ = [
    "Generic",
    "Other",
    "Pet",
    "Shelf",
]


class Generic[T](typing.Protocol):
    def fetch(self: typing.Self, id: str) -> T:
        """Reads one."""


class Other(typing.Protocol):
    def remove(self: typing.Self, id: str) -> None:
        """Remove one."""


@dataclasses.dataclass(frozen=True, kw_only=True)
class Pet:
    name: str


class Shelf(typing.Protocol):
    def read(self: typing.Self, id: str) -> Pet:
        """Reads one."""

    def find(self: typing.Self, id: str) -> Pet:
        """Own doc."""

    def remove(self: typing.Self, id: str) -> None:
        """Remove one."""
