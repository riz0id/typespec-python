from __future__ import annotations

import dataclasses

__all__ = [
    "Admin",
    "Operator",
    "Person",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Admin:
    """Copies User, under its own name."""

    name: str
    role: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Operator:
    id: str
    shift: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Person:
    name: str
