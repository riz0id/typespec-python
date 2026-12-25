# `@python_dataclass`

`@python_dataclass(Python.Mutability.Mutable)` makes a model's dataclass mutable: its class is `@dataclasses.dataclass(frozen=False, kw_only=True)`. Without it a model takes the project default, which is frozen unless the `dataclass-mutability` option says `"mutable"` (see the README's Options section). The argument is a member of `Python.Mutability`, which `lib/main.tsp` declares, so the compiler checks it.

## Choices

| Member | Decorator line |
|---|---|
| `Frozen` (the default) | `@dataclasses.dataclass(frozen=True, kw_only=True)` |
| `Mutable` | `@dataclasses.dataclass(frozen=False, kw_only=True)` |

- A mutable class keeps field-wise equality, so `dataclasses` sets its `__hash__` to `None`. It cannot be a member of a `set` or a dict key, and `hash()` raises `TypeError`. The emitter does not add `unsafe_hash`, since a hash over mutable fields is a choice the model's author should make.
- `kw_only` is not a choice. Every class is keyword-only, so optional fields can come before required ones.

## Rules

- The decorator targets models. Applied to anything else, the compiler reports the wrong target.
- A model's setting comes from the first of three: its own `@python_dataclass`, then its base's setting, then the `dataclass-mutability` option, which is frozen by default. A model with no base and no decorator takes the option.
- A model that extends another and has no setting of its own takes the base's setting. A class must agree with its base: a frozen class cannot inherit from a mutable one, nor a mutable class from a frozen one, and Python raises `TypeError` for either. So a setting that differs from the base's is `invalid-python-dataclass`, and no output is written. The setting of an `@extern_python` base is not known, so a model that extends one is not checked against it: it is frozen unless it says otherwise.
- An `@error` model is never frozen, since Python assigns `__traceback__` on the exceptions it raises. The decorator is `unsupported-decorator` and is skipped.
- A template declaration's decorators never run, so the decorator is `unsupported-decorator` on a template and is skipped. Its instances do not give the declaration's class a setting either.
- A model with `@extern_python` writes no class, so the decorator is `invalid-extern-python`.
- `is` gives the copy its own setting, as it does its own name: a copy takes no `@python_dataclass` from its source. A copy that extends a model still takes that base's setting.

## Example

```typespec
namespace Pets;

@python_dataclass(Python.Mutability.Mutable)
model Draft {
  title: string;
}

model Post extends Draft {
  body: string;
}
```

```python
@dataclasses.dataclass(frozen=False, kw_only=True)
class Draft:
    title: str


@dataclasses.dataclass(frozen=False, kw_only=True)
class Post(Draft):
    body: str
```

`Post` has no setting of its own, so it takes `Draft`'s. Under `dataclass-mutability: mutable`, a model with no decorator and no base is mutable, and one that extends a frozen base is frozen.

## Diagnostics

- `invalid-python-dataclass` (error): a model's setting differs from its base's. No files are written.
- `unsupported-decorator` (warning): `@python_dataclass` on an `@error` model or a template declaration. The decorator is skipped and the rest of the output is written.
- `invalid-extern-python` (error): `@python_dataclass` on an `@extern_python` model.
