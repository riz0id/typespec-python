from __future__ import annotations

import builtins
import dataclasses
import datetime
import decimal
import typing

import ids

__all__ = [
    "Age",
    "Cat",
    "Flag",
    "Moment",
    "Money",
    "Named",
    "On",
    "Pence",
    "Raw",
    "Vet",
    "Weight",
]


#: TypeSpec int32: the range is not enforced.
Age = typing.NewType("Age", int)


#: A switch.
#:
#: An alias of bool, which Python does not let a new type subclass, so it is not a distinct type.
type Flag = bool


Moment = typing.NewType("Moment", datetime.datetime)


#: An amount of money.
Money = typing.NewType("Money", decimal.Decimal)


@dataclasses.dataclass(frozen=True, kw_only=True)
class Named[T: str]:
    name: T


#: TypeSpec int64: the range is not enforced.
#:
#: Deprecated: Use Money.
Pence = typing.NewType("Pence", int)


#: Anything.
Raw = typing.NewType("Raw", object)


Secret = typing.NewType("Secret", bytes)


Weight = typing.NewType("Weight", float)


#: An alias of bool, which Python does not let a new type subclass, so it is not a distinct type.
type On = Flag


class Vet(typing.Protocol):
    def weigh(self: typing.Self, id: ids.PetId) -> Weight: ...


@dataclasses.dataclass(frozen=True, kw_only=True)
class Cat:
    id: ids.PetId
    tag: ids.TagId = dataclasses.field(
        default_factory=lambda: ids.TagId(ids.PetId("t1"))
    )
    other: ids.PetId | None = dataclasses.field(
        default_factory=lambda: ids.PetId("none")
    )
    age: Age = dataclasses.field(default_factory=lambda: Age(1))
    price: Money = dataclasses.field(
        default_factory=lambda: Money(decimal.Decimal("9.5"))
    )
    born: Moment
    secret: Secret | None = None
    nick: ids.PetId | None = dataclasses.field(default_factory=lambda: ids.PetId("kit"))
    weights: list[Weight] = dataclasses.field(
        default_factory=lambda: [Weight(1.5), Weight(2)]
    )
    owner: Named[ids.PetId]
    ages: dict[str, Age]
    blob: Raw
    on: On = True
    flags: list[Flag] = dataclasses.field(default_factory=lambda: [True])

    def __post_init__(self: typing.Self) -> None:
        if self.age < 0:
            raise builtins.ValueError(f"age must be at least 0, got {self.age!r}")
        if self.age > 40:
            raise builtins.ValueError(f"age must be at most 40, got {self.age!r}")
        if self.nick is not None and builtins.len(self.nick) < 1:
            raise builtins.ValueError(
                f"nick length must be at least 1, got {builtins.len(self.nick)}"
            )
