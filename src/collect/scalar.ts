import type { Scalar } from "@typespec/compiler";
import type { PyDecl } from "../ir.js";
import { docWithNotes } from "./ast.js";
import type { CollectContext, Entry } from "./context.js";
import { docOf } from "./docs.js";
import { builtinScalarOf, con, toPyType } from "./type-expr.js";

/**
 * Convert a project scalar. One that extends another is a `typing.NewType` of the Python type of the one it extends:
 * `scalar Id extends string` is `Id = typing.NewType("Id", str)`. Like the scalar, it is a distinct subtype of its base.
 * One with no `extends` is a new type of `object`. The notes of the base, such as the range of an `int32`, go in its
 * documentation, as they do for an alias.
 *
 * A scalar that extends `boolean` is a `type` alias of `bool`, since Python's `bool` cannot be subclassed and a type
 * checker rejects a `NewType` of it. The alias is not a distinct type, which its documentation says.
 */
export function convertScalar(ctx: CollectContext, entry: Entry, scalar: Scalar): PyDecl[] | undefined {
  const base = scalar.baseScalar;
  ctx.beginMember();
  const baseType = base === undefined ? con(undefined, "object") : toPyType(ctx, base);
  if (baseType === undefined) return undefined;
  const notes = [...new Set(ctx.pendingNotes)];
  if (builtinScalarOf(ctx, scalar)?.name === "boolean") {
    notes.push("An alias of bool, which Python does not let a new type subclass, so it is not a distinct type.");
    return [
      {
        kind: "alias",
        name: entry.name,
        params: [],
        target: baseType,
        doc: docWithNotes(docOf(ctx, scalar, scalar.node), notes, entry.deprecated),
        exported: entry.exported,
      },
    ];
  }
  return [
    {
      kind: "newtype",
      name: entry.name,
      base: baseType,
      doc: docWithNotes(docOf(ctx, scalar, scalar.node), notes, entry.deprecated),
      exported: entry.exported,
    },
  ];
}
