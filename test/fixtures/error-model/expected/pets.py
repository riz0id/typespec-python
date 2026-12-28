from __future__ import annotations

import builtins
import dataclasses
import typing

__all__ = [
    "Abort",
    "Exception",
    "Expired",
    "Late",
    "Lost",
    "Missing",
    "NotFound",
    "Pet",
    "Problem",
    "Refused",
    "Ticket",
    "Timeout",
    "Unavailable",
]


@dataclasses.dataclass(eq=False, kw_only=True)
class Exception(builtins.Exception):
    message: str

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(eq=False, kw_only=True)
class Lost(builtins.Exception):
    """A spread copies the properties, and the class has no base but the exception."""

    id: str
    where: str

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(eq=False, kw_only=True)
class NotFound(builtins.Exception):
    """The pet was not found."""

    #: The ID that was looked up.
    id: str
    token: str | None = dataclasses.field(default=None, repr=False)

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(frozen=False, kw_only=True)
class Pet:
    id: str


@dataclasses.dataclass(eq=False, kw_only=True)
class Problem[T](builtins.Exception):
    detail: T

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(eq=False, kw_only=True)
class Timeout(builtins.Exception):
    """The base refers back to this model, so the two share a dependency level."""

    retry: Abort | None = None

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(eq=False, kw_only=True)
class Unavailable(builtins.Exception):
    #: Seconds to wait.
    #:
    #: TypeSpec int32: the range is not enforced.
    retryAfter: int

    def __post_init__(self: typing.Self) -> None:
        if self.retryAfter < 0:
            raise builtins.ValueError(
                f"retryAfter must be at least 0, got {self.retryAfter!r}"
            )

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(eq=False, kw_only=True)
class Abort(Timeout):
    pass


@dataclasses.dataclass(eq=False, kw_only=True)
class Expired(Unavailable):
    """Replaces the check on `retryAfter` with its own."""

    #: TypeSpec int32: the range is not enforced.
    retryAfter: int

    def __post_init__(self: typing.Self) -> None:
        if self.retryAfter < 10:
            raise builtins.ValueError(
                f"retryAfter must be at least 10, got {self.retryAfter!r}"
            )


@dataclasses.dataclass(eq=False, kw_only=True)
class Late(Unavailable):
    """Inherits the check on `retryAfter`, and adds a field."""

    reason: str

    def __post_init__(self: typing.Self) -> None:
        if self.retryAfter < 0:
            raise builtins.ValueError(
                f"retryAfter must be at least 0, got {self.retryAfter!r}"
            )


@dataclasses.dataclass(eq=False, kw_only=True)
class Missing(builtins.Exception, Pet):
    """The base is not an error, so the class is an exception and a subclass of the base."""

    reason: str

    __eq__ = builtins.object.__eq__
    __hash__ = builtins.object.__hash__

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(eq=False, kw_only=True)
class Refused(NotFound):
    """The request was refused."""

    reason: str


@dataclasses.dataclass(eq=False, kw_only=True)
class Ticket(Problem[str]):
    """The base is a template instance."""

    code: str
