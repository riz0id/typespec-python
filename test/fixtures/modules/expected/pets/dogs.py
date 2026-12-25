from __future__ import annotations

import dataclasses

__all__ = [
    "Dog",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Dog:
    name: str
