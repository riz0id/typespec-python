# TypeSpec built-in types to Python

Mapping of [TypeSpec built-in types](https://typespec.io/docs/language-basics/built-in-types/) to the Python types they compile to in `typespec-python`. Library types are written qualified (`datetime.date`) and their module is imported. Builtins are written bare (`int`).

## Numeric

| TypeSpec | Python | Notes |
|---|---|---|
| `numeric` | `decimal.Decimal`, or `float` with `numeric-type: float` | Lossy: `lossy-mapping`. The `numeric-type` option sets it; `decimal` is the default. |
| `integer` | `int` | Python `int` is unbounded, like `integer`. |
| `int8`, `int16`, `int32`, `int64` | `int` | Docstring note: the range is not enforced. |
| `safeint` | `int` | Docstring note: the range is not enforced. |
| `uint8`, `uint16`, `uint32`, `uint64` | `int` | Docstring note: the range is not enforced. |
| `float`, `float64` | `float` | |
| `float32` | `float` | Docstring note: Python floats are 64-bit. |
| `decimal`, `decimal128` | `decimal.Decimal` | |

## Date and time

| TypeSpec | Python | Notes |
|---|---|---|
| `plainDate` | `datetime.date` | |
| `plainTime` | `datetime.time` | |
| `utcDateTime` | `datetime.datetime` | Timezone-aware. |
| `offsetDateTime` | `datetime.datetime` | Lossy: only the UTC offset is kept, as `tzinfo`. |
| `duration` | `datetime.timedelta` | Lossy: ISO durations with months or years cannot be represented. |

## Strings and bytes

| TypeSpec | Python |
|---|---|
| `string` | `str` |
| `url` | `str` |
| `bytes` | `bytes` |

## Boolean, null and unknown

| TypeSpec | Python | Notes |
|---|---|---|
| `boolean` | `bool` | |
| `null` | `None` | |
| `void` | `None` | A return type with no value. |
| `never` | `typing.Never` | |
| `unknown` | `typing.Any` | No option needed: Python is dynamically typed. |

## Collections and optional values

| TypeSpec | Python |
|---|---|
| `Array<T>`, `T[]` | `list[T]` |
| `Record<T>` | `dict[str, T]` |
| `[A, B]` | `tuple[A, B]` |
| `[]` | `tuple[()]` |
| `p?: T` | `p: T \| None = None` |
| `T \| null` | `T \| None` |

A tuple is a `tuple` wherever a type is written: a property, an array element, a member of a union expression, an alias, an operation's parameter or return type, or a template argument. The one exception is a tuple variant of a named union, which gives the variant's class the fields `f0`, `f1` (see [declarations](structural-mapping/declarations.md#named-union)).

## User-defined scalars

A scalar that extends another is a `typing.NewType` of the Python type of the one it extends. See [declarations](structural-mapping/declarations.md#scalar).

| TypeSpec | Python |
|---|---|
| `scalar Id extends string;` | `Id = typing.NewType("Id", str)` |
| `scalar Tag extends Id;` | `Tag = typing.NewType("Tag", Id)` |
| `scalar Raw;` | `Raw = typing.NewType("Raw", object)` |
| `scalar Flag extends boolean;` | `type Flag = bool` (an alias: `bool` cannot be subclassed) |

## Literal types

See [literal-types](literal-types.md).

| TypeSpec | Python |
|---|---|
| `"cat"` | `typing.Literal["cat"]` |
| `4` | `typing.Literal[4]` |
| `true` | `typing.Literal[True]` |
| `Colour.red` | `typing.Literal[Colour.red]` |
| `"a" \| "b"` | `typing.Literal["a", "b"]` |
| `"a" \| null` | `typing.Literal["a"] \| None` |

## Lossy mappings

`numeric`, `offsetDateTime` and `duration` are lossy. Each emits a `lossy-mapping` warning and a docstring note wherever that type is used: on a field, a union variant, an operation's parameter or return type, or an alias. Range-limited integers and `float32` get a note only, since the Python type is still the right kind of value.
