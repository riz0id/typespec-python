import "../dist/src/index.js";

using TypeSpec.Reflection;

/**
 * Sets the Python name of a declaration or member. The name is used exactly.
 * Applies to models, enums, unions, interfaces, union variants, enum members,
 * model properties and interface operations.
 */
extern dec python_name(target: unknown, name: valueof string);

namespace Python {
  /**
   * The `enum` base class of a generated Python enum. Use it with `@python_enum`.
   * `Enum` is the default; `StrEnum`, `IntEnum`, `Flag` and `IntFlag` come from the
   * standard library's `enum` module.
   */
  enum EnumBase {
    Enum,
    StrEnum,
    IntEnum,
    Flag,
    IntFlag,
  }

  /**
   * Whether a model's generated dataclass is frozen, for `@python_dataclass`. `Frozen` is the default. `Mutable`
   * makes the dataclass mutable, which also makes it unhashable, since its equality is field-wise.
   */
  enum Mutability {
    Frozen,
    Mutable,
  }

  /**
   * Where `builtins.Exception` goes among an error's bases, for `@python_error`. `Before` is the default: the class is
   * `(builtins.Exception, Base)`. `After` makes it `(Base, builtins.Exception)`.
   */
  enum InheritOrder {
    Before,
    After,
  }
}

/**
 * Sets the Python base class of an enum. The base is a member of `Python.EnumBase`.
 * `StrEnum` needs string values. `IntEnum` needs integer values. `Flag` and `IntFlag` need
 * non-negative integer values. A member with no value becomes `enum.auto()` for `IntEnum`, `Flag`
 * and `IntFlag`; for `StrEnum` it takes its name.
 */
extern dec python_enum(target: Enum, base: Python.EnumBase);

/**
 * Sets whether a model's generated dataclass is frozen. The argument is a member of `Python.Mutability`. A model that
 * extends another and has no setting of its own takes the base's. A setting that differs from the base's is an error,
 * since a frozen class cannot inherit from a mutable one, or the reverse. An `@error` model and a template declaration
 * are not affected.
 */
extern dec python_dataclass(target: Model, mutability: Python.Mutability);

/**
 * Sets where `builtins.Exception` comes among the bases of an `@error` model's class. The argument is a member of
 * `Python.InheritOrder`, and it defaults to `Before`. It applies to the root of an error hierarchy, the first error of
 * an `extends` chain; on any other model it is skipped with a warning.
 */
extern dec python_error(target: Model, order?: Python.InheritOrder);

/**
 * Sets the `__str__` of a model's generated class from a format string. Each `{name}` is a property of the model,
 * written as its TypeSpec name, and is replaced by that property's value. `{name!r}`, `{name!s}` and `{name!a}`
 * convert it, and `{name:spec}` formats it with a Python format spec. `{{` and `}}` are literal braces. A `@secret`
 * property cannot be named, since `str()` reaches logs.
 */
extern dec python_str(target: Model, format: valueof string);

/**
 * Marks a declaration as already implemented in Python. No code is generated for it. A reference to
 * it imports the module and uses the class, so `path` is a dotted path whose last segment is the
 * class name, such as `"acme.models.User"`. The TypeSpec body is not checked against the class.
 */
extern dec extern_python(target: Model | Enum | Union | Interface | Scalar, path: valueof string);

/**
 * Writes a model, when it is the value of a query parameter, as one query parameter per non-null field, named the
 * parameter's name, then `separator`, then the field's name, as in `date.gte`. `separator` defaults to `"."`. Each
 * field is written as a query parameter of its own type would be, so a list is comma-joined. Elsewhere, such as in a
 * JSON body or a response, the model is written as usual.
 */
extern dec flatten(target: Model, separator?: valueof string);

namespace Python.Http {
  /**
   * The base class of every generated HTTP client, `typespec_python.http.AsyncServiceClient`, from the
   * `typespec-python-runtime` package. An interface of a `@service` namespace becomes a subclass of it when the
   * program imports `@typespec/http`.
   */
  @extern_python("typespec_python.http.AsyncServiceClient")
  model AsyncServiceClient {}

  /**
   * The HTTP methods, `typespec_python.verbs.Verbs`, from the `typespec-python-runtime` package. A client method
   * passes its verb to `call` as a member, such as `Verbs.GET`.
   */
  @extern_python("typespec_python.verbs.Verbs")
  enum Verbs {}

  /**
   * Where an argument goes in a request, `typespec_python.http.Location`, from the `typespec-python-runtime` package.
   * A client method passes the place of a parameter to `call` as a member, such as `Location.HEADER`.
   */
  @extern_python("typespec_python.http.Location")
  enum Location {}
}
