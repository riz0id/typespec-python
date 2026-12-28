from __future__ import annotations

import dataclasses
import typing

__all__ = [
    "Archive",
    "Pet",
    "Read",
    "Store",
    "Vault",
    "Write",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Pet:
    name: str


class Read[T](typing.Protocol):
    """Reads things."""

    def get(self: typing.Self, name: str) -> T:
        """Get one by name."""


class Archive[T](Read[T], typing.Protocol):
    def purge(self: typing.Self) -> None: ...


class Write(typing.Protocol):
    def put(self: typing.Self, pet: Pet) -> None: ...


class Store(Read[Pet], Write, typing.Protocol):
    """Both, and a list."""

    def all(self: typing.Self) -> list[Pet]: ...


class Vault(Archive[Pet], typing.Protocol):
    def get(self: typing.Self, name: str) -> Pet:
        """Redeclared."""
