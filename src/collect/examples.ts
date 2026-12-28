import {
  getOpExamples,
  ignoreDiagnostics,
  isErrorModel,
  serializeValueAsJson,
  type Diagnostic,
  type ModelProperty,
  type OpExample,
  type Program,
  type Type,
  type Value,
} from "@typespec/compiler";
import type { HttpOperation } from "@typespec/http";
import type { PyDefault, PyDoc, PyExample, PyParam } from "../ir.js";
import type { CollectContext } from "./context.js";
import { convertValue, type ValueSite } from "./model.js";

/**
 * The site of an example's value. An example with a value that has no Python form is skipped whole, so nothing is
 * reported for the value itself.
 */
const EXAMPLE_SITE: ValueSite = { unsupported: () => undefined };

/** JSON, as `JSON.parse` gives it, written as a Python literal. `undefined` for a number Python has no literal of. */
function jsonDefault(json: unknown): PyDefault | undefined {
  if (json === null) return { kind: "none" };
  if (typeof json === "string") return { kind: "str", value: json };
  if (typeof json === "boolean") return { kind: "bool", value: json };
  if (typeof json === "number") return Number.isFinite(json) ? { kind: "number", text: String(json) } : undefined;
  if (Array.isArray(json)) {
    const items: PyDefault[] = [];
    for (const item of json) {
      const value = jsonDefault(item);
      if (value === undefined) return undefined;
      items.push(value);
    }
    return { kind: "list", items };
  }
  if (typeof json !== "object") return undefined;
  const entries: { key: string; value: PyDefault }[] = [];
  for (const [key, item] of Object.entries(json)) {
    const value = jsonDefault(item);
    if (value === undefined) return undefined;
    entries.push({ key, value });
  }
  return { kind: "dict", entries };
}

/**
 * The JSON body of a value of a type, as the compiler serializes it, so `@encodedName` and `@encode` apply. `undefined`
 * when the compiler cannot serialize the value.
 */
function bodyOf(ctx: CollectContext, value: Value, type: Type): PyDefault | undefined {
  try {
    const text = JSON.stringify(serializeValueAsJson(ctx.program, value, type));
    // A value the serializer leaves out is `undefined`, which is not JSON.
    return text === undefined ? undefined : jsonDefault(JSON.parse(text));
  } catch {
    return undefined;
  }
}

/**
 * The type an example's return value is the body of: the type of the first response the value fits, as the compiler's
 * serializer picks a variant of a union. `undefined` when that response is an `@error` model, which the method raises,
 * or when its body is not the response's type itself: a response with `@statusCode`, `@header` or `@body` properties
 * has a value that is not the body.
 */
function bodyTypeOf(ctx: CollectContext, http: HttpOperation, value: Value): Type | undefined {
  // The checker has the test of its type relation, which the serializer uses, but its type does not declare it.
  const checker = ctx.program.checker as Program["checker"] & {
    isTypeAssignableTo(source: Type, target: Type, diagnosticTarget: Value): [boolean, readonly Diagnostic[]];
  };
  const source = checker.getValueExactType(value) ?? value.type;
  for (const response of http.responses) {
    if (!ignoreDiagnostics(checker.isTypeAssignableTo(source, response.type, value))) continue;
    if (isErrorModel(ctx.program, response.type)) return undefined;
    const [content, ...rest] = response.responses;
    const body = content?.body;
    const whole = rest.length === 0 && body?.bodyKind === "single" && body.type === response.type;
    return whole ? response.type : undefined;
  }
  return undefined;
}

/**
 * The arguments of an example: the value of each parameter it gives, by the parameter's Python name, in the order of
 * the method's parameters. `undefined` when the example leaves out a required parameter, names one the operation does
 * not have, or gives a value with no Python form.
 */
function argsOf(
  ctx: CollectContext,
  example: OpExample,
  params: readonly PyParam[],
  sources: readonly ModelProperty[],
): PyExample["args"] | undefined {
  const given = new Map<string, Value>();
  if (example.parameters !== undefined) {
    if (example.parameters.valueKind !== "ObjectValue") return undefined;
    for (const [key, entry] of example.parameters.properties) given.set(key, entry.value);
  }
  const args: PyExample["args"] = [];
  for (const [i, source] of sources.entries()) {
    const value = given.get(source.name);
    given.delete(source.name);
    if (value === undefined) {
      if (!source.optional) return undefined;
      continue;
    }
    const converted = convertValue(ctx, EXAMPLE_SITE, value, source.type);
    if (converted === undefined) return undefined;
    args.push({ name: params[i].name, value: converted });
  }
  return given.size === 0 ? args : undefined;
}

/** The response of an example with a return value, or `undefined` when the value cannot be a test's response. */
function responseOf(ctx: CollectContext, http: HttpOperation, value: Value): PyExample["response"] | undefined {
  const type = bodyTypeOf(ctx, http, value);
  if (type === undefined) return undefined;
  const body = bodyOf(ctx, value, type);
  const result = convertValue(ctx, EXAMPLE_SITE, value, type);
  return body === undefined || result === undefined ? undefined : { body, result };
}

/** The docstring of an example's test: its title, then its description. */
function exampleDoc(example: OpExample): PyDoc | undefined {
  const text = [example.title, example.description].filter((part) => part !== undefined && part !== "").join("\n\n");
  return text === "" ? undefined : text.split("\n");
}

/** One example as a test, or `undefined` when it cannot be written as one. */
function convertExample(
  ctx: CollectContext,
  http: HttpOperation,
  example: OpExample,
  params: readonly PyParam[],
  sources: readonly ModelProperty[],
): PyExample | undefined {
  const args = argsOf(ctx, example, params, sources);
  if (args === undefined) return undefined;
  const response = example.returnType === undefined ? undefined : responseOf(ctx, http, example.returnType);
  if (example.returnType !== undefined && response === undefined) return undefined;
  const doc = exampleDoc(example);
  return { ...(doc === undefined ? {} : { doc }), args, ...(response === undefined ? {} : { response }) };
}

/**
 * The `@opExample`s of a client operation, each as a test of the generated test module, in source order. `params` are
 * the method's parameters and `sources` the operation's, index for index. An example that cannot be written as a test
 * is skipped with `unsupported-decorator`: one that leaves out a required parameter, one whose return value is an
 * `@error` model or is not the response's body, and one with a value that has no Python form.
 */
export function opExamplesOf(
  ctx: CollectContext,
  http: HttpOperation,
  params: readonly PyParam[],
  sources: readonly ModelProperty[],
): PyExample[] {
  // The values are written in the test module, so the types they name are not dependencies of the client's module.
  const deps = ctx.currentDeps;
  ctx.currentDeps = new Set();
  try {
    const examples: PyExample[] = [];
    // The compiler applies decorators from the bottom of the source up, so the examples come last to first.
    for (const example of [...getOpExamples(ctx.program, http.operation)].reverse()) {
      const converted = convertExample(ctx, http, example, params, sources);
      if (converted === undefined) ctx.report("unsupported-decorator", http.operation, { name: "opExample" });
      else examples.push(converted);
    }
    return examples;
  } finally {
    ctx.currentDeps = deps;
  }
}
