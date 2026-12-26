import {
  getEncode,
  resolveEncodedName,
  type ModelProperty,
  type Namespace,
  type Program,
  type Scalar,
  type Type,
} from "@typespec/compiler";
import { getHeaderFieldName, isHeader } from "@typespec/http";
import type { PyEncoding, PyField } from "../ir.js";
import type { CollectContext } from "./context.js";
import { elementOf, isArrayOf, isRecordOf } from "./type-expr.js";

/** The namespace at `path` from the global namespace, such as `TypeSpec`, `Http`, or `undefined` when none is declared. */
export function namespaceAt(program: Program, ...path: string[]): Namespace | undefined {
  let ns: Namespace | undefined = program.getGlobalNamespaceType();
  for (const name of path) {
    ns = ns.namespaces.get(name);
    if (ns === undefined) return undefined;
  }
  return ns;
}

/** Whether each program imports `@typespec/http`, found once per program. */
const importsHttpCache = new WeakMap<Program, boolean>();

/**
 * Whether the program imports `@typespec/http`, whose decorators live in `TypeSpec.Http`. Only then do interfaces of a
 * `@service` namespace become clients, and do models carry the wire names and header fields the HTTP runtime reads.
 */
export function importsHttp(program: Program): boolean {
  let found = importsHttpCache.get(program);
  if (found === undefined) {
    found = namespaceAt(program, "TypeSpec", "Http") !== undefined;
    importsHttpCache.set(program, found);
  }
  return found;
}

/** The decorators with a meaning on a model property in a program that imports `@typespec/http`. */
export const WIRE_DECORATORS: readonly string[] = ["encodedName", "header", "encode"];

/**
 * How a model property is named on the wire, for a field named `name` in Python. Its JSON name is set when it differs
 * from `name`: an `@encodedName("application/json", ...)`, or else the TypeSpec name of a property that `@python_name`
 * renames. Its header is the HTTP name of a `@header` property, which a response carries outside its body. A program
 * that does not import `@typespec/http` has no HTTP client, so nothing reads these, and none is set.
 */
export function wireOf(program: Program, prop: ModelProperty, name: string): Pick<PyField, "jsonName" | "header"> {
  if (!importsHttp(program)) return {};
  if (isHeader(program, prop)) return { header: getHeaderFieldName(program, prop) };
  const jsonName = resolveEncodedName(program, prop, "application/json");
  return jsonName === name ? {} : { jsonName };
}

/**
 * The encodings of `@encode` by name. `null` is the default of its type, which the runtime writes without being told.
 * The members of `ArrayEncoding` and any other name are not listed, and have no mapping.
 */
const ENCODINGS: ReadonlyMap<string, PyEncoding | null> = new Map<string, PyEncoding | null>([
  ["rfc3339", null],
  ["ISO8601", null],
  ["base64", null],
  ["unixTimestamp", "unixTimestamp"],
  ["rfc7231", "rfc7231"],
  ["seconds", "seconds"],
  ["milliseconds", "milliseconds"],
  ["base64url", "base64url"],
]);

/** The name of the `@encode` of a property or scalar, `"string"` for `@encode(string)`, or `undefined` with none. */
function encodeName(program: Program, target: Scalar | ModelProperty): string | undefined {
  const data = getEncode(program, target);
  return data === undefined ? undefined : (data.encoding ?? "string");
}

/** The name of the `@encode` of a scalar or of the nearest scalar it extends that has one. */
function scalarEncodeName(program: Program, scalar: Scalar): string | undefined {
  for (let current: Scalar | undefined = scalar; current !== undefined; current = current.baseScalar) {
    const name = encodeName(program, current);
    if (name !== undefined) return name;
  }
  return undefined;
}

/** Whether a type has, at any depth of a union, a collection or its template arguments, a scalar with an encoding. */
function namesEncoding(ctx: CollectContext, type: Type): boolean {
  switch (type.kind) {
    case "Scalar": {
      const name = scalarEncodeName(ctx.program, type);
      return name !== undefined && ENCODINGS.get(name) !== null;
    }
    case "Union":
      return [...type.variants.values()].some((variant) => namesEncoding(ctx, variant.type));
    case "Tuple":
      return type.values.some((value) => namesEncoding(ctx, value));
    case "Model": {
      const element = isArrayOf(ctx, type) || isRecordOf(ctx, type) ? elementOf(type) : undefined;
      if (element !== undefined) return namesEncoding(ctx, element);
      const args = type.templateMapper?.args ?? [];
      return args.some((arg) => "kind" in arg && arg.entityKind === "Type" && namesEncoding(ctx, arg));
    }
    default:
      return false;
  }
}

/**
 * The encoding of a value of `type`: `null` when it is written the default way, or `undefined` after a diagnostic.
 * The `@encode` of `property` comes first, then that of the type's scalar or of a scalar it extends. The encoding is
 * read through an optional or nullable type and through an array, which the runtime passes it to. It cannot reach a
 * scalar inside a record, a tuple, a template argument or a union of different encodings, so those are
 * `unsupported-feature`, reported on `target`.
 */
export function encodingOf(
  ctx: CollectContext,
  type: Type,
  target: Type,
  property?: ModelProperty,
): PyEncoding | null | undefined {
  const own = property === undefined ? undefined : encodeName(ctx.program, property);
  if (own !== undefined) return namedEncoding(ctx, own, target);
  return typeEncoding(ctx, type, target);
}

/** The encoding a name of `@encode` stands for, or `undefined` after reporting one with no mapping. */
function namedEncoding(ctx: CollectContext, name: string, target: Type): PyEncoding | null | undefined {
  const encoding = name === "string" ? "string" : ENCODINGS.get(name);
  if (encoding === undefined) ctx.report("unsupported-feature", target, { feature: `The encoding ${name}` });
  return encoding;
}

function typeEncoding(ctx: CollectContext, type: Type, target: Type): PyEncoding | null | undefined {
  if (type.kind === "Scalar") {
    const name = scalarEncodeName(ctx.program, type);
    return name === undefined ? null : namedEncoding(ctx, name, target);
  }
  if (type.kind === "Model" && isArrayOf(ctx, type)) {
    const element = elementOf(type);
    return element === undefined ? null : typeEncoding(ctx, element, target);
  }
  if (type.kind === "Union") {
    const members = [...type.variants.values()]
      .map((variant) => variant.type)
      .filter((member) => !(member.kind === "Intrinsic" && member.name === "null"));
    const encodings = members.map((member) => typeEncoding(ctx, member, target));
    if (encodings.includes(undefined)) return undefined;
    const distinct = new Set(encodings);
    if (distinct.size <= 1) return encodings[0] ?? null;
    ctx.report("unsupported-feature", target, { feature: "A union whose variants have different encodings" });
    return undefined;
  }
  if (namesEncoding(ctx, type)) {
    ctx.report("unsupported-feature", target, {
      feature: "A scalar with an @encode inside a record, a tuple or a template argument",
    });
    return undefined;
  }
  return null;
}
