from __future__ import annotations

import dataclasses

__all__ = [
    "File",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class File:
    #: TypeSpec uint64: the range is not enforced.
    size: int
