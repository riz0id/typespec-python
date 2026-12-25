from __future__ import annotations

import dataclasses
import enum

__all__ = [
    "Dog",
    "Pet",
    "Size",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Pet:
    name: str


class Size(enum.Enum):
    small = "small"
    large = "large"


@dataclasses.dataclass(frozen=True, kw_only=True)
class Dog(Pet):
    breed: str
