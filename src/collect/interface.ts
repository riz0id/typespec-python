import { isTemplateDeclaration, type Interface, type Operation } from "@typespec/compiler";
import type { PyDecl, PyMethod, PyParam, PyType } from "../ir.js";
import { docWithNotes } from "./ast.js";
import { checkMember } from "./checks.js";
import type { CollectContext, Entry } from "./context.js";
import { getPythonName } from "../decorators.js";
import { docOf, operationDocOf } from "./docs.js";
import { valueLevelName } from "./naming.js";
import { declaredType, optional, toPyType } from "./type-expr.js";

/** The decorators with a meaning on an operation only. */
const OPERATION_DECORATORS: readonly string[] = ["returnsDoc", "errorsDoc"];

/**
 * The documentation of an operation: its own, or else that of the operation it is copied from with `is`. The compiler
 * copies the doc of an instantiated source, but not that of a template declaration, so the source is read here.
 */
function copiedDocOf(ctx: CollectContext, op: Operation): string[] | undefined {
  for (let current: Operation | undefined = op; current !== undefined; current = current.sourceOperation) {
    const doc = operationDocOf(ctx, current, current.node);
    if (doc !== undefined) return doc;
  }
  return undefined;
}

/** One method of a protocol, or `undefined` when the operation cannot be converted. */
function convertOperation(ctx: CollectContext, op: Operation): PyMethod | undefined {
  checkMember(ctx, op.node, OPERATION_DECORATORS);
  const name = valueLevelName(ctx, op, op.name);
  if (name === undefined) return undefined;

  const params: PyParam[] = [];
  // The range and lossy notes of each parameter and of the return type, named after it.
  const notes: string[] = [];
  let failed = false;
  for (const param of op.parameters.properties.values()) {
    checkMember(ctx, param.node);
    const pname = valueLevelName(ctx, param, param.name);
    if (pname === "self") {
      ctx.report("invalid-python-name", param, { name: pname, level: "value-level" });
      failed = true;
      continue;
    }
    ctx.beginMember();
    const inner = toPyType(ctx, param.type);
    if (pname !== undefined) notes.push(...[...new Set(ctx.pendingNotes)].map((note) => `${pname}: ${note}`));
    if (pname === undefined || inner === undefined) {
      failed = true;
      continue;
    }
    params.push({ name: pname, type: param.optional ? optional(inner) : inner, optional: param.optional });
  }
  ctx.beginMember();
  const returns = toPyType(ctx, op.returnType);
  notes.push(...[...new Set(ctx.pendingNotes)].map((note) => `returns: ${note}`));
  if (failed || returns === undefined) return undefined;
  return {
    name,
    params,
    returns,
    doc: docWithNotes(copiedDocOf(ctx, op), notes),
  };
}

/**
 * Convert an interface to a `typing.Protocol`. Its own operations are the methods, and an operation copied with `is`
 * is a method like any other. `extends` is inheritance: the protocol lists the protocols it extends, and the methods
 * it inherits are left to them. An operation that redeclares an inherited one is a Python override.
 */
export function convertInterface(ctx: CollectContext, entry: Entry, iface: Interface): PyDecl[] | undefined {
  const bases: PyType[] = [];
  for (const source of iface.sourceInterfaces) {
    const base = declaredType(ctx, source);
    if (base === undefined) return undefined;
    bases.push(base);
  }
  // The Python name of each inherited operation, with the TypeSpec name it came from.
  const inherited = new Map<string, string>();
  for (const source of iface.sourceInterfaces) {
    for (const op of source.operations.values()) inherited.set(getPythonName(ctx.program, op) ?? op.name, op.name);
  }

  const methods: PyMethod[] = [];
  const seen = new Set<string>();
  let failed = false;
  for (const op of iface.operations.values()) {
    // An inherited operation is a clone declared in its source interface.
    if (op.node?.parent !== iface.node) continue;
    // A templated operation is emitted only once instantiated, so it is left out here.
    if (isTemplateDeclaration(op)) {
      ctx.report("uninstantiated-operation", op, { name: op.name });
      continue;
    }
    const method = convertOperation(ctx, op);
    if (method === undefined) {
      failed = true;
      continue;
    }
    const origin = inherited.get(method.name);
    if (seen.has(method.name) || (origin !== undefined && origin !== op.name)) {
      ctx.report("name-clash", op, { level: "value-level", name: method.name, module: entry.module });
      failed = true;
      continue;
    }
    seen.add(method.name);
    methods.push(method);
  }
  if (failed) return undefined;

  return [
    {
      kind: "protocol",
      name: entry.name,
      params: entry.typeParams,
      bases,
      methods,
      doc: docWithNotes(docOf(ctx, iface, iface.node), [], entry.deprecated),
      exported: entry.exported,
    },
  ];
}
