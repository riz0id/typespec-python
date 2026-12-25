# Union expressions

A union written inline, such as `Dog | Cat`, `string | int32` or `Dog | null`, maps to a Python union, `A | B`. It has no name, so it is not a declaration of its own: each member keeps the mapping it has anywhere else. A named `union` declaration is a different thing; see [declarations.md](structural-mapping/declarations.md#named-union).

## Rules

- A union expression is the union of its members' types, in TypeSpec order: `Dog | Cat` is `Dog | Cat`, and `string | int32` is `str | int`.
- `null` is `None`, wherever it is in the union: `Dog | Cat | null` is `Dog | Cat | None`.
- A union inside a union is flattened: `(Dog | Cat) | Bird` is `Dog | Cat | Bird`.
- Literal members merge into one `typing.Literal`, placed where the first literal is. `"a" | int32 | "b"` is `typing.Literal["a", "b"] | int`. See [literal-types.md](literal-types.md).
- A member identical to an earlier one is dropped, so `int32 | int64` is `int`.
- A member is not dropped because another member contains it: `"a" | string` is `typing.Literal["a"] | str`, as written.
- A union expression works anywhere a type is used:
  - a field, `p: Dog | Cat`;
  - an optional field, `p?: Dog | Cat`, which is `Dog | Cat | None = None`;
  - a type argument, `Page<Dog | Cat>`, which is `Page[Dog | Cat]`;
  - a named union's variant value, `Pet: Dog | Cat`, which gives the variant class a field `value: Dog | Cat`;
  - an operation's parameter or return type;
  - an element of an array or record, `(Dog | Cat)[]`;
  - the target of an alias.
- An alias of a union expression is a PEP 695 alias: `alias Pet = Dog | Cat;` is `type Pet = Dog | Cat`.
- A member that is a lossy scalar adds its docstring note, as it does everywhere else.
- A tuple member is a `tuple`: `[int32, string] | null` is `tuple[int, str] | None`.
- A bound such as `@minValue` on a property whose type is a union expression is skipped with `unsupported-decorator`. The one exception is `T | null`, which is the bound on `T`.

## Members with no mapping

- An object-literal member, `{ a: string } | string`, is NOT SUPPORTED. A class needs a name, and an inline object has none.
- A fractional number literal member, `1.5 | string`, is NOT SUPPORTED. See [literal-types.md](literal-types.md).

A union with such a member fails as a whole, and so does an alias of it.

## Example

```typespec
namespace Pets;

model Dog {
  name: string;
}

model Cat {
  name: string;
}

model Owner {
  pet: Dog | Cat;
  id?: string | int32;
  mood: "happy" | "sad" | int32;
  count: int32 | int64;
}

alias Pet = Dog | Cat;
```

```python
@dataclasses.dataclass(frozen=True, kw_only=True)
class Owner:
    pet: Dog | Cat
    #: TypeSpec int32: the range is not enforced.
    id: str | int | None = None
    #: TypeSpec int32: the range is not enforced.
    mood: typing.Literal["happy", "sad"] | int
    #: TypeSpec int32: the range is not enforced.
    #: TypeSpec int64: the range is not enforced.
    count: int


type Pet = Dog | Cat
```

The output is not wrapped at the line length. A union annotation longer than 88 columns is valid Python, but `ruff format --check` would reformat it.

## Diagnostics

- `unsupported-type` (error): a member has no mapping, as listed above. The message names the kind of member. The same error is reported for an alias whose target is such a union.
- `unsupported-decorator` (warning): a bound on a union expression other than `T | null`.
