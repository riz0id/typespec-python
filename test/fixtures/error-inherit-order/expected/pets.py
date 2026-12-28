from __future__ import annotations

import builtins
import dataclasses
import typing

__all__ = [
    "AfterOrder",
    "BeforeOrder",
    "DefaultOrder",
    "Plain",
]


@dataclasses.dataclass(frozen=False, kw_only=True)
class Plain:
    name: str


@dataclasses.dataclass(eq=False, kw_only=True)
class AfterOrder(Plain, builtins.Exception):
    """The exception comes after the model."""

    code: str

    __eq__ = builtins.object.__eq__
    __hash__ = builtins.object.__hash__

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(eq=False, kw_only=True)
class BeforeOrder(builtins.Exception, Plain):
    """The exception comes before the model, as given."""

    code: str

    __eq__ = builtins.object.__eq__
    __hash__ = builtins.object.__hash__

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(eq=False, kw_only=True)
class DefaultOrder(builtins.Exception, Plain):
    """No order given: the exception comes before the model."""

    code: str

    __eq__ = builtins.object.__eq__
    __hash__ = builtins.object.__hash__

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)
