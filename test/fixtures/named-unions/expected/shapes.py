from __future__ import annotations

import dataclasses

__all__ = [
    "Shape",
    "ShapeCircle",
    "ShapePair",
    "ShapeSquare",
    "Single",
    "SingleOnly",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapeCircle:
    """A circle."""

    radius: float


@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapeSquare:
    value: float


@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapePair:
    """TypeSpec int32: the range is not enforced."""

    f0: int
    f1: str


#: A shape.
type Shape = ShapeCircle | ShapeSquare | ShapePair


@dataclasses.dataclass(frozen=True, kw_only=True)
class SingleOnly:
    value: str


type Single = SingleOnly
