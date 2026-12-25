# `@python_str`

`@python_str("format")` sets the `__str__` of a model's class. The format is a string whose placeholders are the model's properties, named as they are in TypeSpec. The emitter writes it as an f-string over `self`, so the output is ordinary Python that mypy and ruff check. Without the decorator a class keeps the `__str__` it inherits, which is `object.__str__` for a plain model, and the repr for an `@error` root.

## Rules

- `@python_str` targets a model. It applies to a template declaration, whose format is read from the syntax, as the decorators of a template never run. A copy made with `is` takes none, as with `@python_name`.
- A placeholder is `{name}`, where `name` is a property of the model, written as its TypeSpec name. A property renamed with `@python_name` is written as its Python name. A property the model inherits through `extends`, or copies with a spread, may be named.
- `{name!r}`, `{name!s}` and `{name!a}` convert the value, and `{name:spec}` formats it with a Python format spec. The spec may not contain a brace, a quote or a backslash.
- `{{` and `}}` are literal braces, as in Python.
- Positional placeholders (`{}`, `{0}`) and expressions (`{name.attr}`, `{name[0]}`, `{name()}`) are not supported. A placeholder names a property and nothing else.
- A property marked `@secret` cannot be named. `str()` reaches logs, and `@secret` keeps a value out of them. A property of an `@extern_python` base cannot be named either, since the emitter does not know its fields.
- An optional property prints as Python prints `None`.
- A subclass inherits its base's `__str__`. A subclass with its own `@python_str` defines its own.
- On an `@error` root, the format replaces the repr that `__str__` returns, and `repr()` itself is unchanged. An error that extends an error root takes its own format when it has one.
- A format with no placeholder is a plain string.
- A format longer than 88 columns is wrapped as implicit string concatenation in parentheses, since `ruff format` does not split a string.

## Example

```typespec
namespace Records;

@python_str("{key}: {value}")
model Entry {
  key: string;
  value: int32;
}
```

```python
@dataclasses.dataclass(frozen=True, kw_only=True)
class Entry:
    key: str
    value: int

    def __str__(self) -> str:
        return f"{self.key}: {self.value}"
```

`{{{name}}}` with `name` set to `n` prints `{n}`, and `{count:>4}` pads the count to four columns.

## Diagnostics

- `invalid-python-str` (error): the format is not valid for the model. The reason names the first problem: a placeholder that is not a property, a `@secret` property, a positional or expression placeholder, an unbalanced brace, or a property of an `@extern_python` base. The model is not generated.
- `invalid-extern-python` (error): `@python_str` on an `@extern_python` model, whose class is not written.
- `@python_str` on a non-model is a compiler error, `decorator-wrong-target`, since the decorator's target is a model.
