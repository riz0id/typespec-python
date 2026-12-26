import { resolveEncodedName, type ModelProperty, type Namespace, type Program } from "@typespec/compiler";
import { getHeaderFieldName, isHeader } from "@typespec/http";
import type { PyField } from "../ir.js";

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
export const WIRE_DECORATORS: readonly string[] = ["encodedName", "header"];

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
