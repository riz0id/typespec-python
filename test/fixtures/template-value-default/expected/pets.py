from __future__ import annotations

import dataclasses
import typing

__all__ = [
    "Page",
    "Use",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[K: str]:
    kind: K


@dataclasses.dataclass(frozen=True, kw_only=True)
class Use:
    a: typing.ClassVar[Page[typing.Literal["a"]]] = Page[typing.Literal["a"]](kind="a")
