from __future__ import annotations

import dataclasses

__all__ = [
    "Draft",
    "Post",
    "Published",
]


@dataclasses.dataclass(frozen=False, kw_only=True)
class Draft:
    title: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Published:
    title: str


@dataclasses.dataclass(frozen=False, kw_only=True)
class Post(Draft):
    """Takes the mutable setting of its base."""

    body: str
