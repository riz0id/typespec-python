from __future__ import annotations

import builtins
import dataclasses
import decimal
import typing

__all__ = [
    "Account",
    "Animal",
    "Copied",
    "Dog",
    "Entry",
    "Failure",
    "Formatted",
    "NotFound",
    "Page",
    "Puppy",
    "Quoted",
    "Tagged",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Account:
    """A format too long for one line is wrapped as implicit concatenation, since ruff will not split a string."""

    owner: str
    opened: str
    balance: decimal.Decimal

    def __str__(self: typing.Self) -> str:
        return (
            "Account "
            f"{self.owner}"
            " was opened on "
            f"{self.opened}"
            " with a balance of "
            f"{self.balance:>12}"
            " and a long trailing description of the account state"
        )


@dataclasses.dataclass(frozen=True, kw_only=True)
class Animal:
    """An inherited property is a field of the base class, and the subclass names it."""

    name: str


@dataclasses.dataclass(frozen=True, kw_only=True)
class Copied:
    """A copy made with `is` takes no format: its class is its own, with its own `__str__`."""

    key: str
    #: TypeSpec int32: the range is not enforced.
    value: int


@dataclasses.dataclass(frozen=True, kw_only=True)
class Entry:
    key: str
    #: TypeSpec int32: the range is not enforced.
    value: int

    def __str__(self: typing.Self) -> str:
        return f"{self.key}: {self.value}"


@dataclasses.dataclass(eq=False, kw_only=True)
class Failure(builtins.Exception):
    """An `@error` root's format replaces the repr that `__str__` returns by default."""

    #: TypeSpec int32: the range is not enforced.
    code: int
    message: str

    def __str__(self: typing.Self) -> str:
        return f"{self.code}: {self.message}"

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(frozen=True, kw_only=True)
class Formatted:
    """Literal braces are doubled, and conversions and format specs are passed through."""

    name: str
    #: TypeSpec int32: the range is not enforced.
    count: int
    ratio: float
    label: str

    def __str__(self: typing.Self) -> str:
        return f"{{{self.name}}} {self.count:>4} {self.ratio:.2f} {self.label!r}"


@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[T]:
    """A template declaration's format is read from its syntax, since its decorators never run."""

    items: list[T]
    #: TypeSpec int32: the range is not enforced.
    count: int

    def __str__(self: typing.Self) -> str:
        return f"{self.count} items"


@dataclasses.dataclass(frozen=True, kw_only=True)
class Quoted:
    """The quote and the backslash are escaped in the generated f-string."""

    word: str

    def __str__(self: typing.Self) -> str:
        return f'"{self.word}" \\'


@dataclasses.dataclass(frozen=True, kw_only=True)
class Tagged:
    """A renamed property is named by its TypeSpec name, and written as its Python name."""

    klass: str
    note: str | None = None

    def __str__(self: typing.Self) -> str:
        return f"{self.klass} ({self.note})"


@dataclasses.dataclass(frozen=True, kw_only=True)
class Dog(Animal):
    kind: str

    def __str__(self: typing.Self) -> str:
        return f"{self.name} the {self.kind}"


@dataclasses.dataclass(eq=False, kw_only=True)
class NotFound(Failure):
    id: str

    def __str__(self: typing.Self) -> str:
        return f"not found: {self.id}"


@dataclasses.dataclass(frozen=True, kw_only=True)
class Puppy(Dog):
    """A subclass may carry its own format, which replaces the base's `__str__`."""

    def __str__(self: typing.Self) -> str:
        return f"puppy {self.name}"
