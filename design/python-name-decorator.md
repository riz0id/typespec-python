# `@python_name`

`@python_name("name")` sets the Python name of a declaration or member. It is the Python counterpart of `@haskell_name` in `typespec-haskell`.

## Rules

- The name is used exactly as given. It must be a valid Python identifier and must not be a hard keyword (`class`, `from`, `None`, ...). Soft keywords such as `type` and `match` are valid names.
- Targets and what they name:
  - a model, enum, union, interface or union variant names a class (a union variant's class is named exactly, without the union prefix);
  - a scalar that extends another names its new type;
  - a model property, enum member or interface operation names a field, member or method;
  - a namespace has no Python name to set, so `@python_name` on one is `unsupported-decorator` and the name is not used. A scalar with no `extends` names its `NewType` of `object` like any other scalar.
- Without `@python_name`, a class is named after its TypeSpec name with its first letter capitalised (`dog` becomes `Dog`), and a field, member or method keeps its TypeSpec name exactly.
- An invalid name is `invalid-python-name`.
- A model made with `is` does not take the name of its source. TypeSpec copies the source's decorators to the copy, but a model's `@python_name` names its own class, so the copy is named after its own TypeSpec name. Its property decorators are kept.
- A class named like a standard-library module the output imports (`typing`, `datetime`, `decimal`, `enum`, `dataclasses`) is `invalid-python-name`, because the class would shadow the import.

## Example

```typespec
namespace Pets;

@python_name("Feline")
model Cat {
  @python_name("klass")
  `class`: string;
}
```

```python
@dataclasses.dataclass(frozen=True, kw_only=True)
class Feline:
    klass: str
```
