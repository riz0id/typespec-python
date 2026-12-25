from __future__ import annotations

__all__ = [
    "MaybeInt",
    "Name",
]


#: TypeSpec int32: the range is not enforced.
type MaybeInt = int | None


#: A name.
type Name = str
