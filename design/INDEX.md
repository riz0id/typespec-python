# TypeSpec language feature index

How each TypeSpec feature maps to Python in `typespec-python`. The golden fixtures in `test/fixtures/` are the reference output for each mapping.

## Declarations

- [`model`](structural-mapping/declarations.md#model): a frozen, keyword-only dataclass.
- [`enum`](structural-mapping/declarations.md#enum): an `enum.Enum` subclass, or another `enum` base chosen with `@python_enum`.
- [`union`](structural-mapping/declarations.md#named-union): one dataclass per variant, and a PEP 695 alias for their union.
- [`interface`](structural-mapping/declarations.md#interface): a `typing.Protocol`, which `extends` lists as base classes. An operation copied with `is` is a method. An interface of a `@service` namespace in a program that imports `@typespec/http` is an [HTTP client](http-client.md) instead.
- [`alias`](structural-mapping/declarations.md#alias): a PEP 695 `type` alias.
- [Literal types](literal-types.md): `typing.Literal` for string, integer, boolean and enum-member values, and for a union made only of them.
- [Default values](default-values.md): a scalar default is inline; an array, a `Record` or an object default is a `dataclasses.field(default_factory=...)`, so each instance has its own.
- [Union expressions](union-expressions.md): an inline union, such as `Dog | Cat` or `string | int32`, is a Python union of its members.
- [`namespace`](structural-mapping/declarations.md#namespaces): a module, at the lowercased namespace path.
- [`scalar`](structural-mapping/declarations.md#scalar): a scalar that extends another is a `typing.NewType` of it. A scalar with no `extends` is a `typing.NewType` of `object`. A scalar that extends `boolean` is a `type` alias of `bool`. A templated scalar is NOT SUPPORTED (skipped with `unsupported-declaration`), unless marked with [`@extern_python`](extern-python-decorator.md).
- `op` at the top level - NOT SUPPORTED (skipped), unless an interface copies it with `is`, in which case its operations are methods.
- `const`, `dec`, `fn`, `extern` forms - NOT SUPPORTED.
- `...` spreads and `is` copies on models are flattened into the dataclass's fields. `extends` is always a subclass of the base's class, including an `@extern_python` base, and is never flattened. An `@error` model that extends a plain model inherits from `builtins.Exception` and from that model's class. A property of type `never` is left out. An indexer from `Record<T>` is NOT SUPPORTED.
- `internal` leaves a declaration out of its module's `__all__`.

## HTTP

- [HTTP clients](http-client.md): an interface of a `@typespec/http` service is an async httpx client, a dataclass subclass of the runtime's `typespec_python.http.AsyncServiceClient` with one method per operation. Each method passes its verb, its route, its return type and its arguments to the runtime's `call`.

## Templates

- Template declarations become PEP 695 type parameters: `model Page<T>` is `class Page[T]`.
- A template instance is referenced with arguments: `Page<string>` is `Page[str]`.
- Templated interfaces stay parametric. Templated operations are emitted only once instantiated.
- A template parameter constraint is a bound: `model Page<T extends Pet>` is `class Page[T: Pet]`. A value constraint, `extends valueof string`, is a bound of the value's type, and an argument is a literal: `Page<"a">` is `Page[typing.Literal["a"]]`. A constraint with no Python bound is `unsupported-constraint`. See [template parameters](structural-mapping/declarations.md#template-parameters).
- A template parameter default is a type parameter default: `model Page<T = string>` is `class Page[T = str]`, which needs Python 3.13.

## Scalars

- [scalar-type-mapping](scalar-type-mapping.md)

## Documentation

- `@doc` and doc comments become docstrings. Field and member docs use `#:` comments, which Sphinx reads as attribute documentation.
- `#deprecated "message"` on a declaration adds a `Deprecated:` paragraph to its docstring.

## Decorators and directives

- [`@python_name`](python-name-decorator.md)
- [`@extern_python`](extern-python-decorator.md): the declaration already exists in Python, so no code is generated and references import it.
- [`@error`](error-decorator.md): the model's class is an exception: a subclass of `builtins.Exception`, or of the error model it extends. It is not frozen, and its `str()` is its repr.
- [`@python_str`](python-str-decorator.md): the `__str__` of a model's class, from a format string whose placeholders are its properties.
- [`@python_enum`](python-enum-decorator.md): the `enum` base class of an enum (`StrEnum`, `IntEnum`, `Flag`, `IntFlag` or `Enum`).
- [`@python_dataclass`](python-dataclass-decorator.md): whether a model's dataclass is frozen (the default) or mutable. The `dataclass-mutability` option sets the default for models without it.
- [`@minValue`, `@maxValue`, `@minValueExclusive` and `@maxValueExclusive`](range-decorators.md): the bounds of a numeric property, checked in its class's `__post_init__`.
- [`@minLength`, `@maxLength`, `@minItems` and `@maxItems`](length-decorators.md): the length of a string property, or the item count of an array property, checked in `__post_init__`.
- [`@secret`](secret-decorator.md): the field is left out of its class's `repr()`.
- [`@summary`, `@example`, `@returnsDoc` and `@errorsDoc`](documentation-decorators.md): text added to a docstring, with `Returns:` and `Errors:` sections for an operation.
- Other decorators are skipped with `unsupported-decorator`.

## Conventions

- Field and method names are used exactly as written, so the wire names of a serialized model match its TypeSpec.
- Every generated module starts with `from __future__ import annotations`, so classes can refer to each other before they are defined.
- Imports come in two groups: standard-library modules, then the others (generated modules, `@extern_python` modules, and `httpx` and `typespec_python.http` for an HTTP client). Each group is sorted.
- Library references are qualified: `datetime.date`, `typing.Protocol`, `decimal.Decimal`. The import is `import datetime`, never `from datetime import date`, so names cannot clash.
- `__all__` lists every declaration that is not `internal`, sorted.
- Declarations are ordered by dependency level, least first, then by inheritance depth (a base class before the class that extends it), then alphabetically by name.
- A module whose name would shadow a standard-library module the output imports (`Typing` becoming `typing`) is `invalid-python-name`.
- Import cycles between generated modules are a `module-cycle` error.
- A module is a file or a package, never both. A generated module that has generated submodules is a `module-conflict` error. An `@extern_python` module that is generated, or is a submodule or parent of a generated module, is `invalid-extern-python`.
