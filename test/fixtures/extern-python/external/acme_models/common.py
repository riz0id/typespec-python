from __future__ import annotations

import dataclasses

__all__ = ["Email", "Page"]


class Email(str):
    """An email address."""


@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[T]:
    items: list[T]
