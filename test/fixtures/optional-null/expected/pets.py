from __future__ import annotations

import dataclasses

__all__ = [
    "Cat",
    "Owner",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Owner:
    name: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Cat:
    nick: str | None = None
    owner: Owner | None
