from __future__ import annotations

import dataclasses

__all__ = [
    "Account",
    "Session",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Account:
    name: str
    #: The password. It is left out of the repr.
    password: str = dataclasses.field(repr=False)
    pin: str | None = dataclasses.field(default=None, repr=False)
    recovery_code_that_is_long_enough_to_wrap_the_field_line_when_formatted: str = (
        dataclasses.field(repr=False)
    )
    backup_recovery_codes_issued_to_this_account_holder_optional: str | None = (
        dataclasses.field(default=None, repr=False)
    )


@dataclasses.dataclass(frozen=True, kw_only=True)
class Session[T]:
    token: T = dataclasses.field(repr=False)
    user: str
