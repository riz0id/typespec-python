from __future__ import annotations

import builtins
import dataclasses
import decimal
import typing

__all__ = [
    "Cat",
    "Counter",
    "Gauge",
    "Kitten",
    "Page",
    "Shape",
    "ShapeCircle",
    "ShapeSquare",
    "Tabby",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Cat:
    #: Lives left, from 1 to 9.
    #:
    #: TypeSpec uint8: the range is not enforced.
    lives: int
    #: Age in years, when it is known.
    #:
    #: TypeSpec int32: the range is not enforced.
    age: int | None = None
    weight: float | None
    #: TypeSpec float32: Python floats are 64-bit.
    height: float
    price: decimal.Decimal
    offset: int
    name: str

    def __post_init__(self: typing.Self) -> None:
        if self.lives < 1:
            raise builtins.ValueError(f"lives must be at least 1, got {self.lives!r}")
        if self.lives > 9:
            raise builtins.ValueError(f"lives must be at most 9, got {self.lives!r}")
        if self.age is not None and self.age < 0:
            raise builtins.ValueError(f"age must be at least 0, got {self.age!r}")
        if self.weight is not None and self.weight > 100:
            raise builtins.ValueError(
                f"weight must be at most 100, got {self.weight!r}"
            )
        if self.height < 0.5:
            raise builtins.ValueError(
                f"height must be at least 0.5, got {self.height!r}"
            )
        if self.price < decimal.Decimal("0.1"):
            raise builtins.ValueError(f"price must be at least 0.1, got {self.price!r}")
        if self.price > decimal.Decimal("9.9"):
            raise builtins.ValueError(f"price must be at most 9.9, got {self.price!r}")
        if self.offset < -1:
            raise builtins.ValueError(
                f"offset must be at least -1, got {self.offset!r}"
            )


@dataclasses.dataclass(frozen=True, kw_only=True)
class Counter:
    #: TypeSpec int32: the range is not enforced.
    number_of_lives_remaining_after_the_last_check: int
    #: TypeSpec int32: the range is not enforced.
    number_of_lives_remaining_after_the_last_check_in_days: int | None = None

    def __post_init__(self: typing.Self) -> None:
        if self.number_of_lives_remaining_after_the_last_check < 1:
            raise builtins.ValueError(
                f"number_of_lives_remaining_after_the_last_check must be at least 1, got {self.number_of_lives_remaining_after_the_last_check!r}"
            )
        if (
            self.number_of_lives_remaining_after_the_last_check_in_days is not None
            and self.number_of_lives_remaining_after_the_last_check_in_days < 1
        ):
            raise builtins.ValueError(
                f"number_of_lives_remaining_after_the_last_check_in_days must be at least 1, got {self.number_of_lives_remaining_after_the_last_check_in_days!r}"
            )
        if (
            self.number_of_lives_remaining_after_the_last_check_in_days is not None
            and self.number_of_lives_remaining_after_the_last_check_in_days > 100
        ):
            raise builtins.ValueError(
                f"number_of_lives_remaining_after_the_last_check_in_days must be at most 100, got {self.number_of_lives_remaining_after_the_last_check_in_days!r}"
            )


@dataclasses.dataclass(frozen=True, kw_only=True)
class Gauge:
    #: The reading, strictly above zero.
    reading: float
    level: decimal.Decimal | None = None
    ratio: decimal.Decimal

    def __post_init__(self: typing.Self) -> None:
        if self.reading <= 0:
            raise builtins.ValueError(
                f"reading must be greater than 0, got {self.reading!r}"
            )
        if self.level is not None and self.level >= decimal.Decimal(10):
            raise builtins.ValueError(f"level must be less than 10, got {self.level!r}")
        if self.ratio <= decimal.Decimal("0.5"):
            raise builtins.ValueError(
                f"ratio must be greater than 0.5, got {self.ratio!r}"
            )
        if self.ratio >= decimal.Decimal("2.5"):
            raise builtins.ValueError(
                f"ratio must be less than 2.5, got {self.ratio!r}"
            )


@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[T]:
    #: TypeSpec int32: the range is not enforced.
    count: int
    items: list[T]

    def __post_init__(self: typing.Self) -> None:
        if self.count < 1:
            raise builtins.ValueError(f"count must be at least 1, got {self.count!r}")


@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapeCircle:
    radius: float

    def __post_init__(self: typing.Self) -> None:
        if self.radius < 0:
            raise builtins.ValueError(f"radius must be at least 0, got {self.radius!r}")


@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapeSquare:
    side: float


type Shape = ShapeCircle | ShapeSquare


@dataclasses.dataclass(frozen=True, kw_only=True)
class Tabby:
    #: Lives left, from 1 to 9.
    #:
    #: TypeSpec uint8: the range is not enforced.
    lives: int
    #: Age in years, when it is known.
    #:
    #: TypeSpec int32: the range is not enforced.
    age: int | None = None
    weight: float | None
    #: TypeSpec float32: Python floats are 64-bit.
    height: float
    price: decimal.Decimal
    offset: int
    name: str

    def __post_init__(self: typing.Self) -> None:
        if self.lives < 1:
            raise builtins.ValueError(f"lives must be at least 1, got {self.lives!r}")
        if self.lives > 9:
            raise builtins.ValueError(f"lives must be at most 9, got {self.lives!r}")
        if self.age is not None and self.age < 0:
            raise builtins.ValueError(f"age must be at least 0, got {self.age!r}")
        if self.weight is not None and self.weight > 100:
            raise builtins.ValueError(
                f"weight must be at most 100, got {self.weight!r}"
            )
        if self.height < 0.5:
            raise builtins.ValueError(
                f"height must be at least 0.5, got {self.height!r}"
            )
        if self.price < decimal.Decimal("0.1"):
            raise builtins.ValueError(f"price must be at least 0.1, got {self.price!r}")
        if self.price > decimal.Decimal("9.9"):
            raise builtins.ValueError(f"price must be at most 9.9, got {self.price!r}")
        if self.offset < -1:
            raise builtins.ValueError(
                f"offset must be at least -1, got {self.offset!r}"
            )


@dataclasses.dataclass(frozen=True, kw_only=True)
class Kitten(Cat):
    #: TypeSpec uint8: the range is not enforced.
    lives: int

    def __post_init__(self: typing.Self) -> None:
        if self.lives > 3:
            raise builtins.ValueError(f"lives must be at most 3, got {self.lives!r}")
        if self.age is not None and self.age < 0:
            raise builtins.ValueError(f"age must be at least 0, got {self.age!r}")
        if self.weight is not None and self.weight > 100:
            raise builtins.ValueError(
                f"weight must be at most 100, got {self.weight!r}"
            )
        if self.height < 0.5:
            raise builtins.ValueError(
                f"height must be at least 0.5, got {self.height!r}"
            )
        if self.price < decimal.Decimal("0.1"):
            raise builtins.ValueError(f"price must be at least 0.1, got {self.price!r}")
        if self.price > decimal.Decimal("9.9"):
            raise builtins.ValueError(f"price must be at most 9.9, got {self.price!r}")
        if self.offset < -1:
            raise builtins.ValueError(
                f"offset must be at least -1, got {self.offset!r}"
            )
