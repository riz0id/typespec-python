from __future__ import annotations

import dataclasses

__all__ = [
    "Nil",
    "Point",
    "Vector2",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Nil:
    pass


@dataclasses.dataclass(frozen=True, kw_only=True)
class Point:
    #: The point value
    #:
    #: TypeSpec int32: the range is not enforced.
    point: int


@dataclasses.dataclass(frozen=True, kw_only=True)
class Vector2:
    #: The X-coordinate.
    #:
    #: TypeSpec int32: the range is not enforced.
    x: int
    #: The Y-coordinate.
    y: float | None = None
