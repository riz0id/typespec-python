from __future__ import annotations

import dataclasses

import path.to.file

__all__ = [
    "Root",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Root:
    file: path.to.file.File
