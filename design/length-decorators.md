# `@minLength`, `@maxLength`, `@minItems` and `@maxItems`

These TypeSpec decorators bound the length of a string property, and the number of items in an array property. The emitter checks them in the dataclass's `__post_init__`, with `len()`. They are TypeSpec's standard decorators, so no import is needed. Like `@minValue`, the bounds are inclusive: a length equal to the bound passes. See [range-decorators.md](range-decorators.md) for the order of checks and the optional and nullable guard.

## Rules

- `@minLength` and `@maxLength` target a property whose type is a built-in scalar assignable to `string`: `string` and `url`, both `str`. An optional or nullable property is checked the same way. So is a property whose type is a project scalar that extends one of them, such as `scalar Name extends string`: its `typing.NewType` is a `str` at run time.
- `@minItems` and `@maxItems` target a property whose type is an array, `T[]`. An optional or nullable property is checked the same way, and so is a property of a template declaration whose element type is a type parameter.
- A bound on an `@extern_python` scalar, or on a scalar that extends one, is skipped with `unsupported-decorator`, since its Python class is not known to be `str`.
- The compiler rejects a bound on the wrong kind of type, such as `@minLength` on a number or `@minItems` on a string, with `decorator-wrong-target`. The compiler does not run an emitter on a program with errors, so the emitter reports nothing else.
- A template declaration is checked once, in its class. Its bound is read from the syntax, as for value bounds.
- Strings count with Python's `len()`, which counts code points. TypeSpec does not define the unit, and JSON Schema's `minLength` counts code points too.
- The message names the field and the bound, and says "length" for a string and an array alike, so it needs no plural: `code length must be at least 1, got 0`, `tags length must be at most 3, got 4`.

## Example

```typespec
namespace Labels;

model Tag {
  @minLength(1)
  @maxLength(9)
  label: string;

  @minItems(1)
  @maxItems(3)
  colours: string[];
}
```

```python
@dataclasses.dataclass(frozen=True, kw_only=True)
class Tag:
    label: str
    colours: list[str]

    def __post_init__(self) -> None:
        if builtins.len(self.label) < 1:
            raise builtins.ValueError(
                f"label length must be at least 1, got {builtins.len(self.label)}"
            )
        if builtins.len(self.label) > 9:
            raise builtins.ValueError(
                f"label length must be at most 9, got {builtins.len(self.label)}"
            )
        if builtins.len(self.colours) < 1:
            raise builtins.ValueError(
                f"colours length must be at least 1, got {builtins.len(self.colours)}"
            )
        if builtins.len(self.colours) > 3:
            raise builtins.ValueError(
                f"colours length must be at most 3, got {builtins.len(self.colours)}"
            )
```

`builtins` is qualified for the same reason as in [range-decorators.md](range-decorators.md): a generated class named `len` could otherwise shadow the builtin.

## Diagnostics

- `unsupported-decorator` (warning): a length bound on an `@extern_python` scalar, or on a scalar that extends one. The bound is skipped and the rest of the output is written.
