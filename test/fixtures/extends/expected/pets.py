from __future__ import annotations

import builtins
import dataclasses

__all__ = [
    "Animal",
    "Dog",
    "Label",
    "Late",
    "Pair",
    "Problem",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Animal:
    #: TypeSpec int32: the range is not enforced.
    age: int
    name: str

    def __post_init__(self) -> None:
        if self.age < 0:
            raise builtins.ValueError(f"age must be at least 0, got {self.age!r}")


@dataclasses.dataclass(frozen=True, kw_only=True)
class Pair[T]:
    first: T


@dataclasses.dataclass(eq=False, kw_only=True)
class Problem(builtins.Exception):
    reason: str

    def __str__(self) -> str:
        return builtins.repr(self)

    def __reduce__(self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(frozen=True, kw_only=True)
class Dog(Animal):
    """Inherits name, and checks an age of its own."""

    #: TypeSpec int32: the range is not enforced.
    age: int
    breed: str

    def __post_init__(self) -> None:
        if self.age < 1:
            raise builtins.ValueError(f"age must be at least 1, got {self.age!r}")


@dataclasses.dataclass(frozen=True, kw_only=True)
class Label(Pair[str]):
    caption: str | None = None


@dataclasses.dataclass(eq=False, kw_only=True)
class Late(Problem):
    """Extends an error, so it is an error too."""

    when: str
