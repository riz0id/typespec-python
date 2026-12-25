# Declarations

How TypeSpec declarations map to Python. The examples are the golden output in `test/fixtures/`.

## Model

A `model` becomes a frozen, keyword-only dataclass, or a mutable one with `@python_dataclass` (see [python-dataclass-decorator.md](../python-dataclass-decorator.md)). Spreads and `is` copies are flattened: the model's own properties come first, then the copied ones. Properties copied by `is` come before the body's, and properties copied by a spread come where the spread is written. An `is` copy does not take `@extern_python` or `@python_name` from its source, since those name the source's class: the copy is a class of its own, with its own name.

`extends` is inheritance. The class is a subclass of its base's class, which is defined first, and it declares only the properties it declares itself. A property it declares again replaces the inherited one. This holds for every base. The emitter never copies a base's properties into the class: only a spread or `is` copies, as in TypeSpec.

- A base that is `@extern_python` is the class its path names: `model Admin extends User` is `class Admin(acme_models.users.User)`. The emitter does not write that class, so it does not declare or check the base's fields, and it does not check that the class is a dataclass that agrees with the subclass. A subclass with a `__post_init__` of its own replaces the base's.
- A model that extends an error is an error, as TypeSpec has it, so its class is an exception and is not frozen.
- An `@error` model that extends a model that is not an error is a subclass of `builtins.Exception` and of that model's class, in that order. That model must be mutable, or the `extends` is `invalid-error-base`. See [error-decorator.md](../error-decorator.md).

- `p?: T` becomes `p: T | None = None`.
- `p: T | null` becomes `p: T | None`, with no default.
- A property of type `never` is left out: the model does not have it. A `never` that redeclares a property its base class declares is `unsupported-feature`, since Python cannot remove a field the base declares.
- A property that redeclares an inherited one replaces it. Two different properties with one name in the same model are a `name-clash`.
- A default value that is a string, a number, a boolean, `null` or an enum member is the field's Python default: `p: T = v`, or `p?: T = v` with the default in place of `None`. A `decimal` default is a `decimal.Decimal` made from its exact text. An array or an object default is a `list`, a `dict` or a call of its model's class, written with `dataclasses.field(default_factory=...)`. A default with no Python form is `unsupported-feature`. See [default-values.md](../default-values.md).
- An indexer, from `Record<T>` through `is`, `extends` or a spread, is `unsupported-feature`. A dataclass has no field for it.
- Template parameters become PEP 695 type parameters. See [template parameters](#template-parameters).
- The bounds `@minValue`, `@maxValue` and their exclusive forms on a numeric property, and `@minLength`, `@maxLength`, `@minItems` and `@maxItems` on a string or array property, are checked in a `__post_init__`, which raises `ValueError`. See [range-decorators.md](../range-decorators.md) and [length-decorators.md](../length-decorators.md).
- `@secret` on a property gives the field `dataclasses.field(repr=False)`, so `repr()` leaves it out. See [secret-decorator.md](../secret-decorator.md).

```typespec
model Vector2 {
  @doc("The X-coordinate.")
  x: int32;

  @doc("The Y-coordinate.")
  y?: float64;
}
```

```python
@dataclasses.dataclass(frozen=True, kw_only=True)
class Vector2:
    #: The X-coordinate.
    #:
    #: TypeSpec int32: the range is not enforced.
    x: int
    #: The Y-coordinate.
    y: float | None = None
```

## Enum

An `enum` becomes an `enum.Enum` subclass, or the base that `@python_enum` names (see [python-enum-decorator](../python-enum-decorator.md)). A member's value is its TypeSpec value, or its name when it has none. A member name that repeats in one enum is a `name-clash`. A member whose value does not suit the base is `invalid-enum-value`.

```typespec
enum Colour {
  red,
  @doc("The green one.")
  green: "GREEN",
  blue: 3,
}
```

```python
class Colour(enum.Enum):
    red = "red"
    #: The green one.
    green = "GREEN"
    blue = 3
```

## Named union

A named `union` becomes one dataclass per variant, and a PEP 695 alias for their union. A variant's class is named after the union and the variant (`Shape` and `Circle` give `ShapeCircle`), unless the variant has a `@python_name`, which is used exactly.

- A tuple variant `[int32, string]` gives positional fields `f0`, `f1`. Anywhere else a tuple is a `tuple[int, str]`.
- An object-literal variant gives its own fields.
- Any other variant gives one field named `value`.
- A union with one variant still has a variant class and an alias.
- A union whose variants are all unnamed literal types is one alias of a `typing.Literal`, with no variant classes. See [literal-types.md](../literal-types.md).

```typespec
union Shape {
  Circle: { radius: float64 },
  Square: float64,
  Pair: [int32, string],
}
```

```python
@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapeCircle:
    radius: float


@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapeSquare:
    value: float


@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapePair:
    f0: int
    f1: str


type Shape = ShapeCircle | ShapeSquare | ShapePair
```

## Interface

An `interface` becomes a `typing.Protocol`. Each operation is a method, with `self` first. An optional parameter is `T | None = None`, and the parameters from the first optional one on are keyword-only, since Python does not allow a required parameter after an optional one. `void` is `None`.

- `extends` is inheritance: the protocol lists the protocols it extends before `typing.Protocol`, and inherits their methods: `interface Store extends Read<Pet>` is `class Store(Read[Pet], typing.Protocol)`. Only its own operations are written. An operation that redeclares an inherited one is a Python override. A redeclaration with a different signature is an incompatible override that a type checker reports, which the emitter does not check. A method whose Python name matches an inherited one with another TypeSpec name is `name-clash`.
- An operation copied with `is` is a method like any other, with the copied signature. Its docstring is its own, or else the source operation's. A top-level `op` that an interface copies is not written, and it is not reported as `unsupported-declaration`.
- `@summary`, `@returnsDoc` and `@errorsDoc` add to the method's docstring, as `Returns:` and `Errors:` sections. See [documentation-decorators.md](../documentation-decorators.md).
- A templated operation is emitted only once instantiated; an uninstantiated one is `uninstantiated-operation`.
- A parameter named `self` is `invalid-python-name`.

```typespec
interface ReadWrite<T> {
  op read(id: string, limit?: int32): T;
  op write(value: T): void;
}
```

```python
class ReadWrite[T](typing.Protocol):
    def read(self, id: str, *, limit: int | None = None) -> T: ...

    def write(self, value: T) -> None: ...
```

## Alias

An `alias` becomes a PEP 695 `type` alias. Its target maps as a type does everywhere else, so an alias of a union expression is a union: `alias Pet = Dog | Cat;` is `type Pet = Dog | Cat`. An alias of an object type is NOT SUPPORTED. See [union-expressions.md](../union-expressions.md) and [literal-types.md](../literal-types.md).

```typespec
/** A name. */
alias Name = string;
```

```python
#: A name.
type Name = str
```

## Scalar

A `scalar` that extends another becomes a `typing.NewType` of the Python type of the one it extends. Like the scalar, the new type is a distinct subtype of its base: a type checker takes an `Id` where a `str` is wanted, and not the reverse. At run time it is its base, so an `Id` is a `str`.

- The base's docstring notes, such as the range of an `int32`, go in the new type's `#:` comment, with the scalar's own doc.
- A default of the scalar's type is a call of the new type, `Id("a")`, written through `default_factory`. See [default-values.md](../default-values.md).
- `@minValue`, `@minLength` and the other bounds are checked on a property of the scalar's type, as they are on its built-in base.
- `@python_name` names the new type. Without it the name is the scalar's, with its first letter capitalised.
- A scalar may extend an `@extern_python` scalar, whose class is then the base.
- A scalar that extends `boolean`, directly or through another scalar, is a `type` alias of `bool`, since Python's `bool` cannot be subclassed and a type checker rejects a `NewType` of it. `scalar Flag extends boolean` is `type Flag = bool`. The alias is not a distinct type, which its docstring says.
- A scalar with no `extends` is a `NewType` of `object`: `scalar Raw;` is `Raw = typing.NewType("Raw", object)`.
- A templated scalar has no Python form: it is skipped with `unsupported-declaration`, and a reference to it is `unsupported-type`, unless it is marked `@extern_python`.
- A scalar's `init` constructors are not written. A default that calls one is `unsupported-feature`.
- Any other decorator on a scalar is skipped with `unsupported-decorator`.

```typespec
/** The id of a pet. */
scalar PetId extends string;

scalar Age extends int32;
```

```python
#: The id of a pet.
PetId = typing.NewType("PetId", str)


#: TypeSpec int32: the range is not enforced.
Age = typing.NewType("Age", int)
```

## Template parameters

A template parameter of a model, union or interface becomes a PEP 695 type parameter. Its `extends` constraint is the bound, and its default is the default. A default needs Python 3.13 (PEP 696); the rest of the output runs on 3.12.

A parameter that takes a value, `extends valueof string`, is a type parameter bounded by the type of the value: `[K: str]`. Its arguments are literal types, so `Page<"a">` is `Page[typing.Literal["a"]]`, and a value default is a literal default: `N extends valueof int32 = 3` is `N: int = typing.Literal[3]`. A value with no literal type, such as an object or an array, is `unsupported-type`. A bound that is an object or `numeric` type is `unsupported-constraint`. A property whose default is the parameter itself, `kind: string = K`, has no Python form, since a class cannot read a type argument: it is `unsupported-feature`.

```typespec
model Page<T extends Pet = Dog, K extends string | int32 = string> {
  items: T[];
  key: K;
}
```

```python
@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[T: Pet = Dog, K: str | int = str]:
    items: list[T]
    key: K
```

- `T extends unknown` has no bound, since every type meets it.
- A default may name an earlier parameter: `<A, B = A>` is `[A, B = A]`.
- A reference always writes every argument, so `Page` is `Page[Dog, str]` whether or not the class declares the defaults.
- A constraint with no Python bound is `unsupported-constraint`, and the declaration is not written:
  - `T extends valueof string` takes a value, and a Python type parameter takes a type;
  - `T extends {}` or `T extends { name: string }` is an object type, which has no class;
  - `U extends T` names another parameter, which a Python bound cannot;
  - `T extends numeric` would be `decimal.Decimal`, which is not a base class of `int` or `float`.
- A constraint on an `@extern_python` declaration is not read: that class carries its own signature.
- TypeSpec checks a constraint by structure, and Python checks a bound by class. `Page<Stray>` passes TypeSpec when `Stray` has the properties of `Pet` without extending it, but a type checker rejects `Page[Stray]`. The generated code still runs.
- The docstring notes of a bound or a default are not written: a type parameter has no docstring.

## Namespaces

Each namespace becomes a module: `Pets.Dogs` is `pets/dogs.py`, and every package directory gets an `__init__.py`. A namespace segment is lowercased. A module with generated submodules is a package, so it cannot also have declarations of its own: that is a `module-conflict` error, and the namespace's models move to another namespace. Declarations marked `internal` are left out of `__all__`.
