from __future__ import annotations

import dataclasses

__all__ = [
    "Dogs",
    "Page",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[T]:
    items: list[T]
    next: str | None = None


@dataclasses.dataclass(frozen=True, kw_only=True)
class Dogs:
    page: Page[str]
