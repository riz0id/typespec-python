from __future__ import annotations

import dataclasses

__all__ = [
    "Pet",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Pet:
    id: str
