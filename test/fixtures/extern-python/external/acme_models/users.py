from __future__ import annotations

import dataclasses
import enum
import typing

__all__ = ["Role", "Shape", "User", "UserStore"]


class Role(enum.Enum):
    admin = "admin"
    guest = "guest"


type Shape = float


@dataclasses.dataclass(frozen=True, kw_only=True)
class User:
    name: str


class UserStore(typing.Protocol):
    def find(self, id: str) -> User: ...
