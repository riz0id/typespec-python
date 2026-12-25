# `@secret`

`@secret` marks a model property whose value must not reach a log. The emitter gives the field `dataclasses.field(repr=False)`, so the `repr()` of an instance leaves the value out. Construction, equality and hashing are unchanged.

## Rules

- `@secret` targets a model property. It applies to a property of an object-literal union variant, to a property copied by a spread or inherited through `extends`, and to a property of a template declaration, whose decorator is read from the syntax.
- `@secret` on a model, enum, union or scalar is skipped with `unsupported-decorator`.
- The field line is `token: str = dataclasses.field(repr=False)`. An optional field is `pin: str | None = dataclasses.field(default=None, repr=False)`. A line longer than 88 columns is wrapped as `ruff format` wraps it.
- A secret field with an array or object default is `dataclasses.field(default_factory=..., repr=False)`. See [default-values.md](default-values.md).
- Only `repr()` is affected. `==`, `hash()`, `dataclasses.asdict()` and `dataclasses.replace()` still see the value, and so does any serializer that reads the fields. `@secret` keeps values out of logs. It is not access control.

## Example

```typespec
namespace Accounts;

model Account {
  name: string;

  @secret
  password: string;

  @secret
  pin?: string;
}
```

```python
@dataclasses.dataclass(frozen=True, kw_only=True)
class Account:
    name: str
    password: str = dataclasses.field(repr=False)
    pin: str | None = dataclasses.field(default=None, repr=False)
```

## Diagnostics

- `unsupported-decorator` (warning): `@secret` on a model, enum, union or scalar. The decorator is skipped and the rest of the output is written.
