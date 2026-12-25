# `@error`

`@error` marks a model as an error. The emitter makes its class a subclass of `builtins.Exception`, so the generated class can be raised and caught. Unlike other models, it is not frozen: see [Not frozen](#not-frozen).

## Rules

- `@error` targets a model. TypeSpec accepts it on no other declaration.
- The base is `builtins.Exception`, not `BaseException`. `except Exception` catches an error, and `BaseException` is reserved for exits such as `SystemExit` and `KeyboardInterrupt`.
- A model that `extends` an error is a subclass of that error's class, so `except NotFound` catches a `Refused` that extends it. The base class is defined first. The model is an error whether or not it has `@error` itself, as in TypeSpec.
- An `@error` model that extends a model that is not an error is the root of its hierarchy, and inherits from both: `@error model Missing extends Pet` is `class Missing(builtins.Exception, Pet)`. The emitter never copies the base's fields in. To copy them, write a spread: `@error model Missing { ...Pet; }`.
- Such a base must be mutable, with `@python_dataclass(Python.Mutability.Mutable)`. An exception is not frozen, and Python raises `TypeError` for a class that is not frozen and inherits from a frozen one. A frozen base is `invalid-error-base`. An `@extern_python` base is not checked, since the emitter does not write its class.
- A root with a model base also defines `__eq__` and `__hash__` as those of `object`. The model's field-wise `__eq__`, and the `__hash__ = None` of a mutable dataclass, would otherwise be found before `object`'s, so the error would compare equal on the base's fields alone and be unhashable.
- A property the model declares again replaces the one it inherits. The inherited field is not declared again, and the subclass's `__post_init__` replaces the base's. So the base's checks do not run on a redeclared field, and the subclass's own checks apply to it instead.
- The root of an error hierarchy defines `__str__` and `__reduce__`. Its subclasses inherit them.
- `__str__` returns the `repr()`, so `str(err)` and an uncaught traceback name the class and its fields, such as `NotFound(id='42')`. The dataclass `__init__` never sets the exception's `args`, so `Exception.__str__` would otherwise be empty. A `@secret` field is left out, as it is of `repr()`.
- A template error model keeps its type parameters: `@error model Problem<T>` is `class Problem[T](builtins.Exception)`. A template's decorators never run, so its `@error` is read from the syntax. An error model may extend a template instance: `@error model Ticket extends Problem<string>` is `class Ticket(Problem[str])`.
- `@error` on an `@extern_python` model is skipped with `unsupported-decorator`. The class is the one the path names, so the emitter does not write its base.

## Not frozen

Models are frozen dataclasses with field-wise equality and hash. An error is not, for two reasons:

- Python assigns `__traceback__` on the exceptions it raises, and `concurrent.futures` does so too. A frozen dataclass rejects that assignment, so a `ProcessPoolExecutor` worker that raised one would crash with `BrokenProcessPool`.
- An error keeps the identity equality and hash of an exception, rather than the field-wise ones of a model. A non-frozen dataclass with field-wise equality would be unhashable.

Fields can therefore be reassigned on an error. Nothing in the emitter does so.

## Pickling

An error can be pickled and copied. `__reduce__` rebuilds it from its `__dict__` without calling `__init__`, because pickle would otherwise call `__init__` with the empty `args` and fail on a required field. A `@secret` field is pickled too, since a pickled error must carry its fields to another process. `@secret` keeps the value out of `repr()` and so out of logs, not out of a pickle.

Pickling is what carries an exception across a process boundary, such as a `ProcessPoolExecutor` worker returning the exception it raised. The generated classes support that round trip.

## Example

```typespec
namespace Pets;

@error
model NotFound {
  /** The ID that was looked up. */
  id: string;
}

@error
model Refused extends NotFound {
  reason: string;
}
```

```python
@dataclasses.dataclass(eq=False, kw_only=True)
class NotFound(builtins.Exception):
    #: The ID that was looked up.
    id: str

    def __str__(self) -> str:
        return builtins.repr(self)

    def __reduce__(self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(eq=False, kw_only=True)
class Refused(NotFound):
    reason: str
```

## Base order

The class names `builtins.Exception` before the model base by default: `class UserError(builtins.Exception, User)`. `@python_error(Python.InheritOrder.After)` puts it after: `class UserError(User, builtins.Exception)`. `Before` is the default, so `@python_error` is needed only for `After`. The argument is a member of `Python.InheritOrder`, so the compiler checks it.

The order applies to the root of an error hierarchy, the first error of an `extends` chain. On any other error, or a plain model, `@python_error` is `unsupported-decorator` and is skipped. On an `@extern_python` model it is `invalid-extern-python`, since its class is not written.

The root keeps the identity `__eq__` and `__hash__` of an exception in either order, and defines its own `__str__` and `__reduce__`, so the order changes only the methods of the model base that neither of those replaces.

## Diagnostics

- `unsupported-decorator` (warning): `@error` on an `@extern_python` model. The decorator is skipped and the rest of the output is written.
- `invalid-error-base` (error): an `@error` model extends a frozen model. No files are written.
