# `@python_enum`

`@python_enum(Python.EnumBase.X)` chooses the `enum` base class of an enum. Without it, an enum is an `enum.Enum` subclass. The argument is a member of `Python.EnumBase`, which `lib/main.tsp` declares, so the compiler checks it and editors can complete it.

## Choices

| Member | Python base | Members need |
|---|---|---|
| `Enum` | `enum.Enum` (the default) | nothing |
| `StrEnum` | `enum.StrEnum` | string values, or no value (the name is used) |
| `IntEnum` | `enum.IntEnum` | integer values, or no value (`enum.auto()`) |
| `Flag` | `enum.Flag` | non-negative integer values, or no value (`enum.auto()`) |
| `IntFlag` | `enum.IntFlag` | non-negative integer values, or no value (`enum.auto()`) |

- `Flag` and `IntFlag` values need not be powers of two, so composite members such as `all: 3` are allowed.
- `StrEnum` accepts a member with no value, which takes its name.
- `IntEnum`, `Flag` and `IntFlag` accept a member with no value, which becomes `enum.auto()`. For `IntEnum` that is the next integer; for `Flag` and `IntFlag` it is the next power of two after the values before it.
- A member that breaks its base's rule is `invalid-enum-value`, an error. No files are written.
- Spread members are checked against the base of the enum they are spread into.

## Rules

- The decorator targets enums only. Applying it to a model or other declaration is a compiler error (`decorator-wrong-target`).
- The argument must be a `Python.EnumBase` member. A string is a compiler error (`invalid-argument`).
- The base belongs to the enum it decorates. Other enums are unaffected, including enums that spread it.

## Example

```typespec
namespace Pets;

/** Members equal their string values. */
@python_enum(Python.EnumBase.StrEnum)
enum Colour {
  @doc("The red one.")
  red: "RED",
  blue,
}

enum Bit {
  read: 1,
  write: 2,
}

@python_enum(Python.EnumBase.Flag)
enum Access {
  ...Bit,
  all: 3,
}
```

```python
class Colour(enum.StrEnum):
    """Members equal their string values."""

    #: The red one.
    red = "RED"
    blue = "blue"


class Access(enum.Flag):
    read = 1
    write = 2
    all = 3
```
