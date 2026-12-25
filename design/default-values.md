# Default values

A property's default value is the default of its field. The TypeSpec compiler checks each default against the property's type, so the emitter only maps the value. A default that is a string, a number, a boolean, `null` or an enum member is written inline. A collection or an object is written as a factory, so that every instance has its own.

## Rules

- A string, a number, a boolean, `null` and an enum member are written inline: `p: T = v`. A `decimal` default is a `decimal.Decimal` made from its exact text. See [literal-types.md](literal-types.md) for literal types.
- An array, `#[...]`, is a `list`, and each item is converted against the element type. A `Record<T>` object, `#{...}`, is a `dict`, and each value is converted against `T`.
- An array of a tuple type is a Python tuple, and each item is converted against the type at its position: `p: [int32, string] = #[1, "a"]` is `p: tuple[int, str] = (1, "a")`. A tuple is immutable, so it is written inline, unless one of its items is a list, a dict or an object. A tuple of one item keeps its comma: `("a",)`.
- A value of a scalar the emitter writes is a call of its new type, once for each scalar from the built-in type up: for `scalar Tag extends Id` and `scalar Id extends string`, `tag: Tag = "t"` is `Tag(Id("t"))`. A type checker takes a new type's value only through that call.
- A model object, `#{...}`, is a keyword call of the model's class: `Size(width=1)`. It sets the properties the object writes. The others take their own Python defaults.
- A list, dict or object default is `dataclasses.field(default_factory=...)`, with a `lambda` that builds the value. So is a call of a new type: its value is immutable, but `ruff` (RUF009) reports a call in a dataclass default unless it can see that. An empty list is `default_factory=list`, and an empty dict is `default_factory=dict`. A `@secret` field adds `repr=False`, as any secret field does.
- `T | null` takes the default of `T`. An array or object default on any other union is `unsupported-feature`.
- A default is `unsupported-feature` when it has no Python form: a property whose default is a template parameter, such as `kind: string = K` in `model Page<K extends valueof string>`; a scalar constructor such as `utcDateTime.fromISO(...)`; an object of an anonymous model; an object of an `@extern_python` model, whose constructor the emitter does not know; an object that constructs the model its property is declared in, which would never end; or an object that sets a property of type `never`.
- A line too long for the line length is wrapped as `ruff format` wraps it. The factory's opening stays on the field's line, and its items go one per line with a trailing comma.

## Example

```typespec
namespace Pets;

enum Colour {
  red,
  blue,
}

model Size {
  width: integer;
  height?: integer;
}

model Shelf {
  tags: string[] = #["a", "b"];
  empty: string[] = #[];
  labels: Record<string> = #{ top: "x" };
  size: Size = #{ width: 1 };
  colours: Colour[] = #[Colour.red];
  prices: decimal[] = #[1.5];
  @secret
  tokens: string[] = #["t"];
}
```

```python
@dataclasses.dataclass(frozen=True, kw_only=True)
class Shelf:
    tags: list[str] = dataclasses.field(default_factory=lambda: ["a", "b"])
    empty: list[str] = dataclasses.field(default_factory=list)
    labels: dict[str, str] = dataclasses.field(default_factory=lambda: {"top": "x"})
    size: Size = dataclasses.field(default_factory=lambda: Size(width=1))
    colours: list[Colour] = dataclasses.field(default_factory=lambda: [Colour.red])
    prices: list[decimal.Decimal] = dataclasses.field(
        default_factory=lambda: [decimal.Decimal("1.5")]
    )
    tokens: list[str] = dataclasses.field(default_factory=lambda: ["t"], repr=False)
```

`Shelf()` gives each instance its own lists and its own `Size`, so changing one instance's `tags` does not change another's. The factories run when an instance is made, so a class defined later in the module is fine.

A mutable class (`@python_dataclass(Python.Mutability.Mutable)`) takes the same factories.

## Diagnostics

- `unsupported-feature` (error): a default that has no Python form, as listed above. The model is not written.
