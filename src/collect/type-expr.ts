import type { Node, TemplateParameterDeclarationNode } from "@typespec/compiler/ast";
import {
  isArrayModelType,
  isRecordModelType,
  type Enum,
  type EnumMember,
  type Interface,
  type Model,
  type NumericLiteral,
  type Scalar,
  type TemplateParameter,
  type Tuple,
  type Type,
  type Union,
  type Value,
} from "@typespec/compiler";
import { getExternPython, getPythonName } from "../decorators.js";
import type { PyLiteralValue, PyType } from "../ir.js";
import { isDecimalScalar, type NumericType, scalarMapping } from "../scalars.js";
import type { CollectContext, Entry } from "./context.js";

/** A reference to a named type. Without a module it is a builtin or a name of the module being printed. */
export function con(module: string | undefined, name: string, args: PyType[] = []): PyType {
  return { kind: "con", module, name, args };
}

/** The type variables `T`, `U`, ... of a declaration's parameters. */
export function varTypes(names: readonly string[]): PyType[] {
  return names.map((name) => ({ kind: "var" as const, name }));
}

/** The anonymous object type of an inline `{ ... }`, which has no name to refer to. */
export function isAnonymousModel(type: Type): type is Model {
  return type.kind === "Model" && type.name === "";
}

/** `T | None`, the mapping of an optional property or of `T | null`. Unions are flattened. */
export function optional(t: PyType): PyType {
  return unionOf([t, { kind: "none" }]);
}

/**
 * A union of types, flattened. Literal types merge into one `Literal`, placed where the first of them is, so
 * `Literal["a"] | int | Literal["b"]` is `Literal["a", "b"] | int`. A member identical to an earlier one is
 * dropped, so `int32 | int64` is `int`. A single item is returned as it is.
 */
export function unionOf(items: PyType[]): PyType {
  const flat = items.flatMap((t) => (t.kind === "union" ? t.items : [t]));
  const merged: PyType[] = [];
  let literal: Extract<PyType, { kind: "literal" }> | undefined;
  for (const t of flat) {
    if (t.kind !== "literal") {
      if (!merged.some((seen) => sameType(seen, t))) merged.push(t);
      continue;
    }
    if (literal === undefined) {
      literal = { kind: "literal", values: [] };
      merged.push(literal);
    }
    for (const value of t.values) {
      if (!literal.values.some((seen) => sameLiteral(seen, value))) literal.values.push(value);
    }
  }
  return merged.length === 1 ? merged[0] : { kind: "union", items: merged };
}

/**
 * Whether two types are the same type. A `PyType` is plain data, and every builder makes its keys in one fixed
 * order, so two references to one name have the same JSON text. An absent `module` is omitted from that text.
 */
function sameType(a: PyType, b: PyType): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Whether two literal values are the same value. */
function sameLiteral(a: PyLiteralValue, b: PyLiteralValue): boolean {
  if (a.kind === "member" && b.kind === "member") {
    return a.name === b.name && a.enum.name === b.enum.name && a.enum.module === b.enum.module;
  }
  if (a.kind === "str" && b.kind === "str") return a.value === b.value;
  if (a.kind === "int" && b.kind === "int") return a.text === b.text;
  if (a.kind === "bool" && b.kind === "bool") return a.value === b.value;
  return false;
}

/** The declaration a reference names. A template instance keeps its originating template node. */
export function lookupEntry(ctx: CollectContext, type: { node?: Node; templateNode?: Node }): Entry | undefined {
  for (const node of [type.templateNode, type.node]) {
    const entry = node === undefined ? undefined : ctx.byNode.get(node);
    if (entry !== undefined) return entry;
  }
  return undefined;
}

/** A template argument as the compiler holds it: a type, a value, or a literal that may be read as either. */
type TemplateArg = Type | { entityKind: "Value" } | { entityKind: "Indeterminate"; type: Type };

/**
 * The type arguments of a reference. An instance has them in its mapper. A reference to a
 * template declaration from inside itself has none, so its own parameters stand in for them.
 *
 * A literal argument of a constrained parameter, such as `"id"`, may be a type or a value, and here it is the
 * type. An argument that is only a value has no Python type.
 */
function typeArgs(ctx: CollectContext, type: Type, params: readonly string[]): PyType[] | undefined {
  const mapper = (type as { templateMapper?: { args: readonly TemplateArg[] } }).templateMapper;
  if (mapper === undefined) return varTypes(params);
  const out: PyType[] = [];
  for (const arg of mapper.args) {
    if (arg.entityKind === "Value") {
      const value = valueArgType(ctx, arg as Value);
      if (value === undefined) return undefined;
      out.push(value);
      continue;
    }
    const converted = toPyType(ctx, arg.entityKind === "Indeterminate" ? arg.type : arg);
    if (converted === undefined) return undefined;
    out.push(converted);
  }
  return out;
}

/**
 * A value passed to a parameter that takes a value, as the literal type of the value: `"a"` is `typing.Literal["a"]`.
 * A value with no literal type, such as an object, an array or a scalar constructor, has no Python form.
 */
function valueArgType(ctx: CollectContext, value: Value): PyType | undefined {
  switch (value.valueKind) {
    case "StringValue":
      return { kind: "literal", values: [{ kind: "str", value: value.value }] };
    case "BooleanValue":
      return { kind: "literal", values: [{ kind: "bool", value: value.value }] };
    case "NumericValue": {
      const integer = value.value.asBigInt();
      if (integer === null) break;
      return { kind: "literal", values: [{ kind: "int", text: integer.toString() }] };
    }
    case "EnumValue":
      return memberLiteral(ctx, value.value);
    case "NullValue":
      return { kind: "none" };
  }
  ctx.report("unsupported-type", value.type, { type: "A template argument that is not a literal value" });
  return undefined;
}

/** Name used in a diagnostic for a type that has no mapping. */
function describe(type: Type): string {
  if ("name" in type && typeof type.name === "string" && type.name !== "") return type.name;
  return type.kind.toLowerCase();
}

/**
 * Whether the emitter writes a scalar, as a `typing.NewType`: a scalar of this project that is not `@extern_python`.
 */
export function isGeneratedScalar(ctx: CollectContext, scalar: Scalar): boolean {
  return ctx.isProject(scalar) && getExternPython(ctx.program, scalar) === undefined;
}

/**
 * The built-in scalar a scalar is at run time: itself, or for a scalar the emitter writes, the built-in one its
 * `extends` chain reaches, since a `typing.NewType` is its base at run time. `undefined` when the chain ends in a scalar
 * with no base or in an `@extern_python` one, whose class the emitter does not know.
 */
export function builtinScalarOf(ctx: CollectContext, scalar: Scalar): Scalar | undefined {
  let current: Scalar | undefined = scalar;
  while (current !== undefined && ctx.isProject(current)) {
    if (!isGeneratedScalar(ctx, current)) return undefined;
    current = current.baseScalar;
  }
  return current;
}

function scalarType(ctx: CollectContext, scalar: Scalar): PyType | undefined {
  // A project scalar has an entry when it extends another or is marked `@extern_python`; otherwise this reports it.
  if (ctx.isProject(scalar)) return declaredType(ctx, scalar);
  const mapping = scalarMapping(scalar.name, numericTypeOf(ctx));
  if (mapping === undefined) {
    ctx.report("unsupported-type", scalar, { type: scalar.name });
    return undefined;
  }
  const python = mapping.module === undefined ? mapping.name : `${mapping.module}.${mapping.name}`;
  if (mapping.lossy !== undefined) {
    ctx.report("lossy-mapping", scalar, { type: scalar.name, python, reason: mapping.lossy });
    ctx.pendingNotes.push(`Lossy: ${mapping.lossy}`);
  }
  if (mapping.note !== undefined) ctx.pendingNotes.push(mapping.note);
  return con(mapping.module, mapping.name);
}

/** Convert a TypeSpec type used in a declaration. `undefined` after an error has been reported. */
export function toPyType(ctx: CollectContext, type: Type): PyType | undefined {
  switch (type.kind) {
    case "Scalar":
      return scalarType(ctx, type);

    case "Intrinsic":
      switch (type.name) {
        case "null":
        case "void":
          return { kind: "none" };
        case "never":
          return con("typing", "Never");
        case "unknown":
          return con("typing", "Any");
        default:
          ctx.report("unsupported-type", type, { type: describe(type) });
          return undefined;
      }

    case "Model":
      return modelType(ctx, type);

    case "Union":
      return unionType(ctx, type);

    case "Enum":
      return declaredType(ctx, type);

    case "String":
      return { kind: "literal", values: [{ kind: "str", value: type.value }] };

    case "Boolean":
      return { kind: "literal", values: [{ kind: "bool", value: type.value }] };

    case "Number":
      return integerLiteral(ctx, type);

    case "EnumMember":
      return memberLiteral(ctx, type);

    case "TemplateParameter":
      return { kind: "var", name: templateParamName(type) };

    case "Tuple":
      return tupleType(ctx, type);

    default:
      ctx.report("unsupported-type", type, { type: describe(type) });
      return undefined;
  }
}

/** A tuple, `[int32, string]`, which is a `tuple` of its items' types: `tuple[int, str]`. */
function tupleType(ctx: CollectContext, tuple: Tuple): PyType | undefined {
  const items: PyType[] = [];
  for (const value of tuple.values) {
    const converted = toPyType(ctx, value);
    if (converted === undefined) return undefined;
    items.push(converted);
  }
  return { kind: "tuple", items };
}

/** The declared name of a template parameter, such as `T`. */
function templateParamName(type: TemplateParameter): string {
  return (type.node as TemplateParameterDeclarationNode).id.sv;
}

/** The built-in `Array` and `Record` models. The element type is the indexer's value, or the first template argument. */
function isBuiltin(ctx: CollectContext, model: Model, name: string): boolean {
  return !ctx.isProject(model) && model.name === name;
}

/**
 * Whether a model is an array, `T[]`. The compiler marks an array by its indexer, which a template's `T[]` may
 * not carry, so the built-in `Array` is recognised by name as well.
 */
export function isArrayOf(ctx: CollectContext, model: Model): boolean {
  return isArrayModelType(model) || isBuiltin(ctx, model, "Array");
}

export function elementOf(model: Model): Type | undefined {
  return model.indexer?.value ?? (model.templateMapper?.args[0] as Type | undefined);
}

/** Whether a model is a record, `Record<T>`, whose values are a `dict` in Python. */
export function isRecordOf(ctx: CollectContext, model: Model): boolean {
  return isRecordModelType(model) || isBuiltin(ctx, model, "Record");
}

/** The Python type of `numeric`, from the `numeric-type` option. `decimal` unless the option says `float`. */
export function numericTypeOf(ctx: CollectContext): NumericType {
  return ctx.options["numeric-type"] === "float" ? "float" : "decimal";
}

/**
 * Whether a TypeSpec type is `decimal`, or a union expression with `decimal` among its variants, so a numeric default
 * of it is a `decimal.Decimal`. A scalar the emitter writes is decimal when the built-in scalar it extends is. A named
 * union is a class rather than a union of its variants, so it is not decimal.
 */
export function isDecimalType(ctx: CollectContext, type: Type): boolean {
  if (type.kind === "Union") {
    if (lookupEntry(ctx, type) !== undefined) return false;
    return [...type.variants.values()].some((variant) => isDecimalType(ctx, variant.type));
  }
  const builtin = type.kind === "Scalar" ? builtinScalarOf(ctx, type) : undefined;
  return builtin !== undefined && isDecimalScalar(builtin.name, numericTypeOf(ctx));
}

/** The element type of a built-in `Array` or `Record`, converted. */
function elementType(ctx: CollectContext, model: Model): PyType | undefined {
  const elem = elementOf(model);
  return elem === undefined ? undefined : toPyType(ctx, elem);
}

function modelType(ctx: CollectContext, model: Model): PyType | undefined {
  if (isArrayOf(ctx, model)) {
    const elem = elementType(ctx, model);
    return elem === undefined ? undefined : { kind: "list", elem };
  }
  if (isRecordOf(ctx, model)) {
    const value = elementType(ctx, model);
    return value === undefined ? undefined : { kind: "dict", key: con(undefined, "str"), value };
  }
  return declaredType(ctx, model);
}

/** A reference to a declaration in the project, with its type arguments. */
export function declaredType(ctx: CollectContext, type: Model | Enum | Union | Scalar | Interface): PyType | undefined {
  const entry = lookupEntry(ctx, type);
  if (entry === undefined) {
    ctx.report("unsupported-type", type, { type: describe(type) });
    return undefined;
  }
  const args = typeArgs(ctx, type, entry.params);
  if (args === undefined) return undefined;
  ctx.currentDeps.add(entry.id);
  return { kind: "con", module: entry.module, name: entry.name, args };
}

/** The type that `T | null` is nullable over, or `undefined` for any other union. */
export function nullableInner(union: Union): Type | undefined {
  const variants = [...union.variants.values()].map((v) => v.type);
  const nonNull = variants.filter((t) => !(t.kind === "Intrinsic" && t.name === "null"));
  return variants.length === 2 && nonNull.length === 1 ? nonNull[0] : undefined;
}

/**
 * A named union is a reference to its declaration. A union expression has no name, so it is the union of its
 * members, in TypeSpec order: `T | null` is `T | None`, and `"a" | int32` is `Literal["a"] | int`. A tuple member is
 * a `tuple`. An object-literal member has no class to refer to, so it is not supported.
 */
function unionType(ctx: CollectContext, union: Union): PyType | undefined {
  if (lookupEntry(ctx, union) !== undefined) return declaredType(ctx, union);

  const items: PyType[] = [];
  for (const variant of union.variants.values()) {
    if (isAnonymousModel(variant.type)) {
      ctx.report("unsupported-type", variant.type, { type: "An object type in a union expression" });
      return undefined;
    }
    const converted = toPyType(ctx, variant.type);
    if (converted === undefined) return undefined;
    items.push(converted);
  }
  return unionOf(items);
}

/** An integer literal. A fractional one has no Python `Literal`, which takes only integers, strings, booleans and enum members. */
function integerLiteral(ctx: CollectContext, type: NumericLiteral): PyType | undefined {
  const integer = type.numericValue.asBigInt();
  if (integer === null) {
    ctx.report("unsupported-type", type, { type: "A non-integer numeric literal" });
    return undefined;
  }
  return { kind: "literal", values: [{ kind: "int", text: integer.toString() }] };
}

/** An enum member, which a `Literal` names as `Enum.member`. The enum is a dependency, like any declaration a type refers to. */
function memberLiteral(ctx: CollectContext, member: EnumMember): PyType | undefined {
  const enumRef = declaredType(ctx, member.enum);
  if (enumRef === undefined || enumRef.kind !== "con") return undefined;
  const name = getPythonName(ctx.program, member) ?? member.name;
  return { kind: "literal", values: [{ kind: "member", enum: enumRef, name }] };
}

/** Whether a type is a literal type, which a `Literal` can hold. */
function isLiteralType(type: Type): boolean {
  return type.kind === "String" || type.kind === "Number" || type.kind === "Boolean" || type.kind === "EnumMember";
}

/**
 * The variants of a union made only of literal types and `null`, with at least one literal. Any other union
 * gives `undefined`. Such a union is one `Literal`, with `None` in it when `null` is a variant.
 */
export function literalUnionParts(union: Union): Type[] | undefined {
  const variants = [...union.variants.values()].map((v) => v.type);
  const literalOrNull = variants.every((t) => isLiteralType(t) || (t.kind === "Intrinsic" && t.name === "null"));
  return literalOrNull && variants.some(isLiteralType) ? variants : undefined;
}

/** The type of a union made only of literal types and `null`, from `literalUnionParts`. */
export function literalUnionType(ctx: CollectContext, variants: readonly Type[]): PyType | undefined {
  const items: PyType[] = [];
  for (const variant of variants) {
    const converted = toPyType(ctx, variant);
    if (converted === undefined) return undefined;
    items.push(converted);
  }
  return unionOf(items);
}
