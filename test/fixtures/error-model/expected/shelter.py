from __future__ import annotations

import dataclasses

import pets

__all__ = [
    "Full",
]


@dataclasses.dataclass(eq=False, kw_only=True)
class Full(pets.NotFound):
    """The base is an error in another module."""

    #: TypeSpec int32: the range is not enforced.
    capacity: int
