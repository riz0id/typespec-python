# `@minValue`, `@maxValue`, `@minValueExclusive` and `@maxValueExclusive`

These TypeSpec decorators bound a numeric property. `@minValue(n)` and `@maxValue(n)` are inclusive: a value equal to the bound passes. `@minValueExclusive(n)` and `@maxValueExclusive(n)` are exclusive: a value equal to the bound fails. The emitter checks them in the dataclass's `__post_init__`, so building an instance with a value outside the bounds raises `ValueError`. They are TypeSpec's own decorators, from its standard library, so no import is needed.

## Rules

- Targets: a model property whose type is a built-in numeric scalar: `int8` to `int64`, `uint8` to `uint64`, `safeint`, `integer`, `float`, `float32`, `float64`, `numeric`, `decimal` or `decimal128`. An optional property (`p?: T`) or a nullable one (`p: T | null`) is checked the same way. So is a property whose type is a project scalar that extends one of them, such as `scalar Age extends int32`: its `typing.NewType` is an `int` at run time.
- A bound on a date, time or duration property is not checked: it is skipped with an `unsupported-decorator` warning. So is a bound on a type parameter, or on a scalar with no built-in base.
- A bound on an operation parameter is skipped with `unsupported-decorator`: a parameter is not a field, and a protocol method checks nothing.
- The compiler allows one lower bound and one upper bound on a property. `@minValue` and `@minValueExclusive` together is a compile error, and so is the same pair on the upper side.
- A field is checked in declaration order. Within a field, the lower bound is checked before the upper one.
- An optional or nullable field is checked only when it is not `None`.
- A field of a `numeric`, `decimal` or `decimal128` type is a `decimal.Decimal`, and its bound is written as one too, so that the comparison is exact. A whole-number bound is written as an integer, `decimal.Decimal(10)`; any other as a string, `decimal.Decimal("0.1")`. A `float` bound such as `0.1` would not compare exactly with a Decimal.
- A dataclass checks every field it has, including the fields it inherits through `extends` or copies with a spread. A property that redeclares an inherited one is checked with its own bounds only. The fields of an `@extern_python` base are not checked, since that class owns them.
- A template declaration is checked too, once, in its class. The compiler never runs the decorators of a template declaration, so the bound is read from the syntax.
- The compiler checks each bound against its property's type: `@minValue(1.5)` on an `int32` is an error, and a minimum above the maximum is `invalid-range`.
- The message names the field, the bound and the value: `lives must be at least 1, got 0`, `lives must be greater than 0, got 0`. It is raised as `builtins.ValueError`. `builtins` is imported and qualified, so that a generated class named `ValueError` cannot shadow it. The name `builtins` is reserved for the same reason.

## Example

```typespec
namespace Pets;

model Cat {
  @minValue(1)
  @maxValue(9)
  lives: uint8;

  @minValue(0)
  age?: int32;

  @minValue(0.1)
  price: decimal;

  @minValueExclusive(0)
  @maxValueExclusive(30)
  weight?: float64;
}
```

```python
from __future__ import annotations

import builtins
import dataclasses
import decimal

__all__ = [
    "Cat",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Cat:
    #: TypeSpec uint8: the range is not enforced.
    lives: int
    #: TypeSpec int32: the range is not enforced.
    age: int | None = None
    price: decimal.Decimal
    weight: float | None = None

    def __post_init__(self) -> None:
        if self.lives < 1:
            raise builtins.ValueError(f"lives must be at least 1, got {self.lives!r}")
        if self.lives > 9:
            raise builtins.ValueError(f"lives must be at most 9, got {self.lives!r}")
        if self.age is not None and self.age < 0:
            raise builtins.ValueError(f"age must be at least 0, got {self.age!r}")
        if self.price < decimal.Decimal("0.1"):
            raise builtins.ValueError(f"price must be at least 0.1, got {self.price!r}")
        if self.weight is not None and self.weight <= 0:
            raise builtins.ValueError(
                f"weight must be greater than 0, got {self.weight!r}"
            )
        if self.weight is not None and self.weight >= 30:
            raise builtins.ValueError(
                f"weight must be less than 30, got {self.weight!r}"
            )
```

## Diagnostics

- `unsupported-decorator` (warning): a bound on a non-numeric property, on a type parameter, or on an operation parameter. The bound is skipped and the rest of the output is written.
- A bound the compiler rejects, such as `@minValue` on a string, is reported by the compiler (`decorator-wrong-target`). The compiler does not run an emitter on a program with errors, so the emitter reports nothing else.

- An `@extern_python` scalar that extends a numeric or string type is checked as that built-in type, such as `@extern_python("acme_models.money.Cents") scalar Cents extends int64;`. The emitter assumes its class supports the comparison, so `@minValue(0)` generates `if self.total < 0`.
