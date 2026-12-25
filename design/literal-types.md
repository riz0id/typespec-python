# Literal types

TypeSpec literal types (`"cat"`, `4`, `true` and an enum member such as `Colour.red`) compile to `typing.Literal[...]`. A union made only of literal types, with or without `null`, is one `Literal` that holds all its values. `null` in the union makes it `| None`.

## Rules

- A string literal is a Python string literal, written with JSON escapes.
- An integer literal is an `int`, written in decimal. A fractional number literal such as `1.5` is `unsupported-type`: `typing.Literal` takes integers, strings, booleans and enum members, and PEP 586 excludes floats.
- `true` and `false` are `True` and `False`.
- An enum member is written as its enum and its name, `Colour.red`. When the enum is in another generated module, the reference is qualified with that module, and the module is imported.
- A union of literal types, and `null`, is one `Literal` with its values in TypeSpec order. Values repeated in one union appear once. `"a" | "b" | null` is `typing.Literal["a", "b"] | None`.
- A union of one literal and `null` keeps the rule for `T | null`: `"a" | null` is `typing.Literal["a"] | None`.
- An alias of a union of literal types is a PEP 695 alias of the `Literal`.
- A named union whose variants are all unnamed literal types is one alias of the `Literal`, and has no variant classes. A named variant, such as `Created: "created"`, keeps the variant-class rule, so it is a dataclass with `value: typing.Literal["created"]`.
- A union that mixes literal types with other types, such as `"a" | int32`, is a union expression: `typing.Literal["a"] | int`. See [union-expressions.md](union-expressions.md).
- A literal property default (`p: "a" = "a"`) is the field's Python default, `p: typing.Literal["a"] = "a"`. See [declarations.md](structural-mapping/declarations.md#model). An array or object default is not a literal: see [default-values.md](default-values.md).
- The documentation of an unnamed variant of a literal union is not carried into the output.

## Example

```typespec
namespace Pets;

enum Colour {
  red,
  blue,
}

model Cat {
  kind: "cat";
  legs: 4;
  indoor: true;
  colour: Colour.red;
  size?: "small" | "large";
}

alias Mode = "fast" | "slow";

union Level {
  "low",
  "high",
}
```

```python
from __future__ import annotations

import dataclasses
import enum
import typing

__all__ = [
    "Cat",
    "Colour",
    "Level",
    "Mode",
]


class Colour(enum.Enum):
    red = "red"
    blue = "blue"


type Level = typing.Literal["low", "high"]


type Mode = typing.Literal["fast", "slow"]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Cat:
    kind: typing.Literal["cat"]
    legs: typing.Literal[4]
    indoor: typing.Literal[True]
    colour: typing.Literal[Colour.red]
    size: typing.Literal["small", "large"] | None = None
```

## Diagnostics

- `unsupported-type`: a fractional number literal, used where a type is needed, such as a field or a type argument.
- `unsupported-feature`: an unnamed variant of a named union that mixes literal types with other types.

The output is not wrapped at the line length. A `Literal[...]` longer than 88 columns is valid Python, but `ruff format --check` would reformat it.
