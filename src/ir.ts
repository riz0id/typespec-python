/**
 * Plain-data model of the Python output. The collector builds it from the TypeSpec program, the
 * analysis checks it, and the renderer prints it. Nothing here depends on the compiler.
 */

import type { EnumBase } from "./names.js";

/** Docstring or comment text, one entry per line. Lines are copied unchanged. */
export type PyDoc = string[];

/**
 * A Python type annotation.
 *
 * `module` qualifies a name that is not declared in the module being printed: a standard-library
 * type (`datetime.date`) or a generated module (`pets.cats.Cat`). It is absent for builtins and for
 * names declared in the module itself.
 */
export type PyType =
  | {
      kind: "con";
      module?: string;
      name: string;
      args: PyType[];
    }
  | { kind: "var"; name: string }
  | { kind: "list"; elem: PyType }
  | { kind: "dict"; key: PyType; value: PyType }
  | { kind: "tuple"; items: PyType[] }
  | { kind: "union"; items: PyType[] }
  | { kind: "literal"; values: PyLiteralValue[] }
  | { kind: "none" };

/**
 * One value of a `typing.Literal`. Literal types merge into one `Literal` that holds all their values, so
 * the union `"a" | "b"` is `typing.Literal["a", "b"]`.
 */
export type PyLiteralValue =
  | { kind: "str"; value: string }
  | { kind: "int"; text: string }
  | { kind: "bool"; value: boolean }
  | { kind: "member"; enum: Extract<PyType, { kind: "con" }>; name: string };

/**
 * The default value of a field, as a Python value. `decimal` is written as a `decimal.Decimal` made from its exact
 * text. `member` is a member of an enum, which the module must be able to name. `list`, `dict` and `object` are
 * collections and class instances, which a field takes through `dataclasses.field(default_factory=...)`, so each
 * instance has its own. An `object` is a call of its model's class with keyword arguments. A `tuple` is immutable, so
 * it is written inline unless one of its items is a collection or a class instance. A `call` is a value of a scalar the
 * emitter writes as a `typing.NewType`, which takes it by a call: `Id("a")`. It goes through `default_factory` as well.
 */
export type PyDefault =
  | { kind: "str"; value: string }
  | { kind: "number"; text: string }
  | { kind: "bool"; value: boolean }
  | { kind: "none" }
  | { kind: "decimal"; text: string }
  | { kind: "member"; enum: Extract<PyType, { kind: "con" }>; name: string }
  | { kind: "list"; items: PyDefault[] }
  | { kind: "tuple"; items: PyDefault[] }
  | { kind: "dict"; entries: { key: string; value: PyDefault }[] }
  | { kind: "object"; type: Extract<PyType, { kind: "con" }>; args: { name: string; value: PyDefault }[] }
  | { kind: "call"; type: Extract<PyType, { kind: "con" }>; value: PyDefault };

/**
 * A bound from a constraint decorator, checked in `__post_init__`. The subject is the field's value, or the
 * length of a string or array field. The renderer writes a `decimal.Decimal` bound as a `Decimal`, so that
 * the comparison is exact.
 */
export interface PyCheck {
  /** What the bound applies to: the value of a numeric field, or the length of a string or array field. */
  subject: "value" | "length";
  /** Whether the bound is a lower bound (`@minValue`, `@minLength`) or an upper bound. */
  side: "min" | "max";
  /** Whether the bound is excluded from the range (`@minValueExclusive`, `@maxValueExclusive`). */
  exclusive: boolean;
  /** The number, as TypeSpec spells it in decimal notation, such as `-1` or `0.1`. */
  value: string;
  /** Whether the field is a `decimal.Decimal`. Only a value bound on a decimal field is one. */
  decimal: boolean;
}

export interface PyField {
  name: string;
  type: PyType;
  /** Written `= None`. Set for an optional TypeSpec property. */
  optional: boolean;
  /** The default the property declares, written in place of `None` when it is set. */
  default?: PyDefault;
  doc?: PyDoc;
  /** The constraint decorators of the property, lower bounds first, each checked in `__post_init__`. */
  checks?: PyCheck[];
  /** Set by `@secret`: the field is left out of `repr()`, so it does not reach a log. */
  secret?: boolean;
  /**
   * Set for a property whose type is an instance of a template that defaults a property to a template parameter. The
   * instance is written as a `typing.ClassVar` holding the instance, since a Python default cannot read a type argument.
   */
  classVar?: boolean;
  /**
   * Set for a field the class inherits from a generated base class. The class checks it in `__post_init__`, but does
   * not declare it again. A field of a base class the emitter does not write is not listed at all.
   */
  inherited?: boolean;
  /**
   * The JSON name of the field, when it differs from its Python name: set by `@encodedName("application/json", ...)`,
   * or the TypeSpec name of a property renamed with `@python_name`. Written as `metadata={"json": ...}`, which the HTTP
   * runtime reads. Only set in a program that imports `@typespec/http`.
   */
  jsonName?: string;
  /**
   * The response header the field is read from, set by `@typespec/http`'s `@header` on a model property. Written as
   * `metadata={"header": ...}`, which the HTTP runtime reads.
   */
  header?: string;
  /**
   * How the field's value is written on the wire when it is not written the default way, set by `@encode` on the
   * property or on the scalar of its type. Written as `metadata={"encode": ...}`, which the HTTP runtime reads.
   */
  encode?: PyEncoding;
}

/**
 * An encoding of `@encode` that is not the default of its type: the value of a member of
 * `typespec_python.http.Encoding`. `string` is a number or boolean written as text.
 */
export type PyEncoding = "string" | "unixTimestamp" | "rfc7231" | "seconds" | "milliseconds" | "base64url";

/**
 * A PEP 695 type parameter of a class or alias. `bound` is the template parameter's `extends` constraint, written
 * `T: Bound`. `default` is its default, written `T = Default`, which needs Python 3.13.
 */
export interface PyTypeParam {
  name: string;
  bound?: PyType;
  default?: PyType;
}

/**
 * A dataclass, which a model, a union variant or an object-literal union variant becomes. `base` is the class of the
 * model it extends. An error model is an exception, so `exception` is set and the class is not frozen. The root of an
 * error hierarchy is an error whose base, if it has one, is not an error: `errorRoot` is set, the class inherits from
 * `builtins.Exception` before `base`, and it defines the error methods. `redeclares` is set when the class redeclares
 * a field of a generated base class.
 */
export interface PyDataclass {
  kind: "dataclass";
  name: string;
  params: PyTypeParam[];
  fields: PyField[];
  doc?: PyDoc;
  exported: boolean;
  base?: PyType;
  redeclares?: boolean;
  /** Set for an error model, whose class is an exception and so is not frozen. */
  exception?: boolean;
  /** Set for the first error of its `extends` chain, whose class names `builtins.Exception` as a base. */
  errorRoot?: boolean;
  /** For an error root: whether `builtins.Exception` comes before or after the model base. Absent means before. */
  errorOrder?: "before" | "after";
  /** Whether the class is frozen. Absent means frozen. A mutable class is `false`. Not set for an exception. */
  frozen?: boolean;
  /** Set by `@python_str`: the parts of the class's `__str__`. For an error root it replaces the repr. */
  str?: PyStrPart[];
}

/**
 * One part of a `@python_str` format: literal text, or a field of the class with an optional conversion (`r`, `s` or
 * `a`) and a format spec. The renderer writes the parts as an f-string over `self`.
 */
export type PyStrPart = { text: string } | { field: string; conv?: "r" | "s" | "a"; spec?: string };

/** An `enum` subclass. Each member's value is a Python literal. */
export interface PyEnum {
  kind: "enum";
  name: string;
  /** The `enum` base class: `Enum` unless `@python_enum` chose another. */
  base: EnumBase;
  /** Without a value the member is `enum.auto()` (IntEnum, Flag, IntFlag). */
  members: { name: string; value?: string | number; doc?: PyDoc }[];
  doc?: PyDoc;
  exported: boolean;
}

export interface PyParam {
  name: string;
  type: PyType;
  optional: boolean;
}

export interface PyMethod {
  name: string;
  params: PyParam[];
  returns: PyType;
  doc?: PyDoc;
}

/** A `typing.Protocol` class, which an interface becomes. Its operations are the methods. */
export interface PyProtocol {
  kind: "protocol";
  name: string;
  params: PyTypeParam[];
  /** The protocols this one extends, listed before `typing.Protocol`. */
  bases: PyType[];
  methods: PyMethod[];
  doc?: PyDoc;
  exported: boolean;
}

/** A PEP 695 `type` alias. Named unions and aliases become these. */
export interface PyAlias {
  kind: "alias";
  name: string;
  params: PyTypeParam[];
  target: PyType;
  doc?: PyDoc;
  exported: boolean;
}

/**
 * A `typing.NewType`, which a scalar that extends another becomes: `scalar Id extends string` is
 * `Id = typing.NewType("Id", str)`. It is a distinct subtype of `base` to a type checker, and `base` itself at run time.
 */
export interface PyNewType {
  kind: "newtype";
  name: string;
  /** The class the new type is a subtype of: the Python type of the scalar it extends. */
  base: PyType;
  doc?: PyDoc;
  exported: boolean;
}

/**
 * Where an argument goes in an HTTP request: the name of a member of `typespec_python.http.Location`. `QUERY_EXPLODE`
 * is a query parameter whose list value repeats the parameter (`explode: true`). `QUERY_FLATTEN` is a query parameter
 * whose `@flatten` model value is written as one query parameter per field. `BODY` is the whole body, and `FIELD`
 * is one property of an object body.
 */
export type PyLocation = "PATH" | "QUERY" | "QUERY_EXPLODE" | "QUERY_FLATTEN" | "HEADER" | "BODY" | "FIELD";

/**
 * One `@opExample` of a client method, which is one test of the module's test module. The test calls the method with
 * `args` against a transport that answers with `response.body`, and compares what the method returns with
 * `response.result`.
 */
export interface PyExample {
  /** The example's title, then its description: the docstring of the test. */
  doc?: PyDoc;
  /** The argument of each parameter the example gives, in the order of the method's parameters. */
  args: { name: string; value: PyDefault }[];
  /**
   * The example's return value: `body` is its JSON, written as a Python literal, and `result` is the value the method
   * returns for it. Absent when the example gives none, so the transport answers with no body and nothing is compared.
   */
  response?: { body: PyDefault; result: PyDefault };
}

/** One operation of an HTTP client: a method that sends its request through `AsyncServiceClient.call`. */
export interface PyClientMethod extends PyMethod {
  /** The HTTP verb, upper case: `GET`. */
  verb: string;
  /** The route of the operation, with a `{name}` placeholder for each path parameter: `/v2/positions/{id}`. */
  path: string;
  /**
   * The location and wire name of each parameter that does not take the default: a path parameter whose `{name}` is
   * its Python name, or a comma-joined query parameter of the same name. Only those parameters are listed, and it is
   * absent when every parameter takes the default. A parameter with an `encoding` is listed too. A `QUERY_FLATTEN`
   * parameter has a `separator`, which goes between its wire name and a field's.
   */
  wire?: {
    name: string;
    location: PyLocation;
    wireName: string;
    encoding?: PyEncoding;
    separator?: string;
  }[];
  /**
   * Whether the return type is a class, which `call` takes as `type[T]`. Any other type (a union, a `Literal`, a
   * `type` alias, a new type) is passed as itself, and the result is cast to the return type.
   */
  classReturn: boolean;
  /** The id of the operation's `@useAuth` scheme, such as `"BearerAuth"`. Written as `auth="..."`. */
  auth?: string;
  /** The encoding of the response body, when it is not the default of its type. Written as `encoding="..."`. */
  encoding?: PyEncoding;
  /** The operation's `@opExample`s that can be written as tests, in source order. Absent when it has none. */
  examples?: PyExample[];
}

/**
 * An HTTP client, which an interface of a `@typespec/http` service becomes: a dataclass subclass of the runtime's
 * `AsyncServiceClient`. Its URL field holds the origin of the service, from `@server`.
 */
export interface PyClient {
  kind: "client";
  name: string;
  /** `typespec_python.http.AsyncServiceClient`, through the `Python.Http` declaration of the library. */
  base: PyType;
  /** `typespec_python.verbs.Verbs`, through the `Python.Http` declaration of the library. A verb is one of its members. */
  verbs: PyType;
  /**
   * `typespec_python.http.Location`, through the `Python.Http` declaration of the library. A parameter's place in the
   * request is one of its members.
   */
  location: PyType;
  /** The name of the URL field, such as `data_url`. */
  urlField: string;
  /** The URL of the service's `@server`. */
  url: string;
  /** The description of the `@server`, the doc of the URL field. */
  urlDoc?: PyDoc;
  /** The `@error` model that an error response decodes to. Without one the base's `decode_error` is kept. */
  errorType?: PyType;
  methods: PyClientMethod[];
  doc?: PyDoc;
  exported: boolean;
}

export type PyDecl = PyDataclass | PyEnum | PyProtocol | PyAlias | PyNewType | PyClient;

export interface PyModule {
  /** Dotted Python module name, such as `pets.dogs`. */
  name: string;
  decls: PyDecl[];
}
