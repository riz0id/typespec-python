from __future__ import annotations

import dataclasses

__all__ = [
    "Feline",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Feline:
    klass: str
