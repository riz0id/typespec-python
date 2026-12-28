import type { PyClient, PyDecl, PyDefault, PyType, PyTypeParam } from "./ir.js";

/** A named type, `con`, found inside a type annotation. */
type ConNode = Extract<PyType, { kind: "con" }>;

/**
 * A default and every value nested in it, outermost first. A list's, a tuple's and a dict's items are the values inside
 * it, and an object's are its arguments.
 */
export function defaultNodes(value: PyDefault): PyDefault[] {
  switch (value.kind) {
    case "list":
    case "tuple":
      return [value, ...value.items.flatMap(defaultNodes)];
    case "dict":
      return [value, ...value.entries.flatMap((e) => defaultNodes(e.value))];
    case "object":
      return [value, ...value.args.flatMap((a) => defaultNodes(a.value))];
    case "call":
      return [value, ...defaultNodes(value.value)];
    default:
      return [value];
  }
}

/**
 * The types a default names: an enum that a member is written through, the class an object is a call of, and the new
 * type a scalar's value is a call of. They are named on import, so the module of each is needed.
 */
export function defaultTypes(value: PyDefault | undefined): PyType[] {
  if (value === undefined) return [];
  return defaultNodes(value).flatMap((node) => {
    if (node.kind === "member") return [node.enum];
    if (node.kind === "object" || node.kind === "call") return [node.type];
    return [];
  });
}

/** Whether a declaration is a client with an example on one of its methods, which the module's test module tests. */
export function hasExamples(decl: PyDecl): decl is PyClient {
  return decl.kind === "client" && decl.methods.some((method) => method.examples !== undefined);
}

/** The types that type parameters name: their bounds and their defaults. */
function paramTypes(params: readonly PyTypeParam[]): PyType[] {
  return params.flatMap((p) => [p.bound, p.default]).filter((t): t is PyType => t !== undefined);
}

/**
 * Every type a declaration names in its source: the annotations, the aliased type of an alias, the base class
 * of a dataclass, the bounds and defaults of its type parameters, and the types a default names (see `defaultTypes`).
 * An inherited field is not declared in its subclass, so its type and default are not named there.
 */
function typesOfDecl(decl: PyDecl): PyType[] {
  switch (decl.kind) {
    case "dataclass":
      return [
        ...paramTypes(decl.params),
        ...(decl.base === undefined ? [] : [decl.base]),
        ...decl.fields.filter((f) => !f.inherited).flatMap((f) => [f.type, ...defaultTypes(f.default)]),
      ];
    case "enum":
      return [];
    case "protocol":
      return [
        ...paramTypes(decl.params),
        ...decl.bases,
        ...decl.methods.flatMap((m) => [...m.params.map((p) => p.type), m.returns]),
      ];
    case "alias":
      return [...paramTypes(decl.params), decl.target];
    case "newtype":
      return [decl.base];
    case "client":
      // `decode_error` takes an `httpx.Response`, so a client with an error model names `httpx`.
      return [
        decl.base,
        ...(decl.methods.length === 0 ? [] : [decl.verbs]),
        ...(decl.methods.some((m) => m.wire !== undefined) ? [decl.location] : []),
        ...(decl.errorType === undefined
          ? []
          : [decl.errorType, { kind: "con" as const, module: "httpx", name: "Response", args: [] }]),
        ...decl.methods.flatMap((m) => [...m.params.map((p) => p.type), m.returns]),
      ];
  }
}

/**
 * The module of every named type the declarations' annotations refer to. Built-in names have none. A
 * `typing.Literal` refers to `typing`, and an enum member in a `Literal` refers to the enum's module.
 */
export function referencedModules(decls: readonly PyDecl[]): Set<string> {
  const modules = new Set<string>();
  for (const decl of decls) {
    for (const t of typesOfDecl(decl)) {
      if (containsLiteral(t)) modules.add("typing");
      for (const con of conNodes(t)) {
        if (con.module !== undefined) modules.add(con.module);
      }
    }
  }
  return modules;
}

/** Whether a type annotation has a `typing.Literal` in it, at any depth. */
function containsLiteral(type: PyType): boolean {
  switch (type.kind) {
    case "literal":
      return true;
    case "con":
      return type.args.some(containsLiteral);
    case "list":
      return containsLiteral(type.elem);
    case "dict":
      return containsLiteral(type.key) || containsLiteral(type.value);
    case "tuple":
    case "union":
      return type.items.some(containsLiteral);
    default:
      return false;
  }
}

/** Every `con` node inside a type, including the type itself. An enum member in a `Literal` is its enum's `con`. */
export function conNodes(type: PyType): ConNode[] {
  switch (type.kind) {
    case "con":
      return [type, ...type.args.flatMap(conNodes)];
    case "list":
      return conNodes(type.elem);
    case "dict":
      return [...conNodes(type.key), ...conNodes(type.value)];
    case "tuple":
    case "union":
      return type.items.flatMap(conNodes);
    case "literal":
      return type.values.flatMap((v) => (v.kind === "member" ? [v.enum] : []));
    default:
      return [];
  }
}
