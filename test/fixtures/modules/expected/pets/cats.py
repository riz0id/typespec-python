from __future__ import annotations

import dataclasses

import pets.dogs

__all__ = [
    "Cat",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Cat:
    dog: pets.dogs.Dog
