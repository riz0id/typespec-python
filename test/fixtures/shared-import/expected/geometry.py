from __future__ import annotations

import dataclasses

__all__ = [
    "Vector2",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Vector2:
    #: TypeSpec int32: the range is not enforced.
    x: int
    #: TypeSpec int32: the range is not enforced.
    y: int
