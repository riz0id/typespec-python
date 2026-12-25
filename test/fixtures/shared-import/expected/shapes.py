from __future__ import annotations

import dataclasses

import geometry

__all__ = [
    "Line",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Line:
    start: geometry.Vector2
    end: geometry.Vector2
