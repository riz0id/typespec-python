import type { Type, Union } from "@typespec/compiler";
import { SyntaxKind } from "@typespec/compiler/ast";
import type { PyDataclass, PyDecl, PyField, PyType } from "../ir.js";
import { docWithNotes } from "./ast.js";
import { checkMember } from "./checks.js";
import type { CollectContext, Entry } from "./context.js";
import { docOf } from "./docs.js";
import { getPythonName } from "../decorators.js";
import { typeLevelName, validName } from "./naming.js";
import { convertFields } from "./model.js";
import {
  con,
  isAnonymousModel,
  literalUnionParts,
  literalUnionType,
  toPyType,
  unionOf,
  varTypes,
} from "./type-expr.js";

/**
 * The fields of one variant. A tuple variant gives positional fields `f0`, `f1`, ...; an
 * object-literal variant gives its own fields; any other type gives one field named `value`.
 */
function variantFields(ctx: CollectContext, entry: Entry, t: Type): PyField[] | undefined {
  if (t.kind === "Tuple") {
    const fields: PyField[] = [];
    for (const [i, value] of t.values.entries()) {
      const type = toPyType(ctx, value);
      if (type === undefined) return undefined;
      fields.push({ name: `f${i}`, type, optional: false });
    }
    return fields;
  }
  if (isAnonymousModel(t)) return convertFields(ctx, t, entry.module);
  const type = toPyType(ctx, t);
  return type === undefined ? undefined : [{ name: "value", type, optional: false }];
}

/**
 * A union of literal values whose variants have no names, such as `union Level { "low", "high" }`. It has no
 * variant to make a class of, so it is one alias for the `Literal` of its values.
 */
function literalAlias(ctx: CollectContext, entry: Entry, union: Union, literals: Type[]): PyDecl[] | undefined {
  for (const variant of union.variants.values()) checkMember(ctx, variant.node);
  ctx.beginMember();
  const target = literalUnionType(ctx, literals);
  if (target === undefined) return undefined;
  return [
    {
      kind: "alias",
      name: entry.name,
      params: entry.typeParams,
      target,
      doc: docWithNotes(docOf(ctx, union, union.node), [], entry.deprecated),
      exported: entry.exported,
    },
  ];
}

/**
 * Convert a named union to a dataclass per variant, and a type alias for their union. A variant's
 * class is named after the union and the variant, `Shape` and `Circle` give `ShapeCircle`, unless the
 * variant has a `@python_name`, which is used exactly.
 */
export function convertUnion(ctx: CollectContext, entry: Entry, union: Union): PyDecl[] | undefined {
  if (union.node?.kind === SyntaxKind.UnionStatement && union.node.extends !== undefined) {
    ctx.report("unsupported-feature", union, { feature: "A union with extends" });
    return undefined;
  }

  const literals = literalUnionParts(union);
  if (literals !== undefined && [...union.variants.values()].every((v) => typeof v.name !== "string")) {
    return literalAlias(ctx, entry, union, literals);
  }

  const classes: PyDataclass[] = [];
  const variantRefs: PyType[] = [];
  const params = varTypes(entry.params);
  let failed = false;
  for (const variant of union.variants.values()) {
    if (typeof variant.name !== "string") {
      ctx.report("unsupported-feature", variant, { feature: "An unnamed union variant" });
      failed = true;
      continue;
    }
    checkMember(ctx, variant.node);
    const member = typeLevelName(ctx, variant, variant.name);
    if (member === undefined) {
      failed = true;
      continue;
    }
    const className = getPythonName(ctx.program, variant) !== undefined ? member : `${entry.name}${member}`;
    if (validName(ctx, variant, className, "type-level") === undefined) {
      failed = true;
      continue;
    }
    ctx.beginMember();
    const fields = variantFields(ctx, entry, variant.type);
    if (fields === undefined) {
      failed = true;
      continue;
    }
    // An object-literal variant's notes are on its own fields. Any other variant's notes are its class's.
    const notes = isAnonymousModel(variant.type) ? [] : [...new Set(ctx.pendingNotes)];
    classes.push({
      kind: "dataclass",
      name: className,
      params: entry.typeParams,
      fields,
      doc: docWithNotes(docOf(ctx, variant, variant.node), notes),
      exported: entry.exported,
    });
    variantRefs.push(con(undefined, className, params));
  }
  if (failed) return undefined;

  // A union with no variants has no value, so the alias is `Never`.
  const target = variantRefs.length === 0 ? con("typing", "Never") : unionOf(variantRefs);
  return [
    ...classes,
    {
      kind: "alias",
      name: entry.name,
      params: entry.typeParams,
      target,
      doc: docWithNotes(docOf(ctx, union, union.node), [], entry.deprecated),
      exported: entry.exported,
    },
  ];
}
