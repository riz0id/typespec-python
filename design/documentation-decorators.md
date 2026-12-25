# `@summary`, `@example`, `@returnsDoc` and `@errorsDoc`

These TypeSpec decorators add text to a docstring. They do not change any type, field or signature.

## Rules

- `@summary("text")` on any declaration or member is the first paragraph of its docstring, above the `@doc` or doc comment text. On its own, it is the whole docstring. A field shows it in its `#:` comment.
- `@example(value, options)` on a model, scalar, enum, union or property adds an `Example:` paragraph for each example, in source order. A `title` option makes the heading `Example: <title>`. A `description` option follows the heading. The value comes last, as one line of JSON, from the compiler's serialization, so encoded names and enum wire values are the ones a client sees.
- An example the compiler cannot serialize is skipped with `unsupported-decorator`. So is an example on a template declaration, since the compiler does not run the decorators of a template declaration.
- `@returnsDoc("text")` and `@errorsDoc("text")` on an operation add a `Returns:` and an `Errors:` section after the operation's text. Only the decorators count: a `@returns` tag in a doc comment is already part of the comment's text. The section is `Errors:` rather than `Raises:`, because TypeSpec errors are returned, not raised, and a Protocol method returns them.
- A declaration's docstring is its summary, then its text, then its examples. An operation's is its summary, its text, its `Returns:` section, its `Errors:` section, and then any lossy or range notes.
- `@opExample` is not implemented, and an operation takes no `@example`.

## Layout

A section's body is indented four spaces under its heading. `ruff format` takes the indentation of the lines after a docstring's first line as the docstring's margin. So a docstring that begins with a section heading has its opening quotes on a line of their own, which keeps the indented body where it is.

## Example

```typespec
namespace Docs;

@summary("A pet, for the store.")
@example(#{name: "Fluffy", lives: 9})
model Pet {
  @summary("The name.")
  name: string;

  lives: uint8;
}

interface Store {
  @summary("Gets a pet by id.")
  @returnsDoc("The pet with the id.")
  @errorsDoc("Not found, or the id is malformed.")
  op get(id: string): Pet;
}
```

```python
@dataclasses.dataclass(frozen=True, kw_only=True)
class Pet:
    """A pet, for the store.

    Example:
    {\"name\":\"Fluffy\",\"lives\":9}
    """

    #: The name.
    name: str
    #: TypeSpec uint8: the range is not enforced.
    lives: int


class Store(typing.Protocol):
    def get(self, id: str) -> Pet:
        """Gets a pet by id.

        Returns:
            The pet with the id.

        Errors:
            Not found, or the id is malformed.
        """
```

## Diagnostics

- `unsupported-decorator` (warning): an example the compiler cannot serialize, or an example on a template declaration. The example is skipped and the rest of the output is written.
