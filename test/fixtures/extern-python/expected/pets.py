from __future__ import annotations

import dataclasses

import acme_models.common
import acme_models.users

__all__ = [
    "Account",
    "Admin",
    "Member",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Account:
    user: acme_models.users.User
    role: acme_models.users.Role
    shape: acme_models.users.Shape
    email: acme_models.common.Email
    page: acme_models.common.Page[acme_models.users.User]
    member: acme_models.users.User
    contacts: acme_models.common.Page[acme_models.common.Email] | None = None


type Member = acme_models.users.User


@dataclasses.dataclass(frozen=True, kw_only=True)
class Admin(acme_models.users.User):
    """Extends an extern model, so its class is a subclass of the hand-written one."""

    #: TypeSpec int32: the range is not enforced.
    level: int
