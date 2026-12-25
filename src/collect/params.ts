import type { Expression, Scalar, Type } from "@typespec/compiler";
import { SyntaxKind, type Node, type TemplateParameterDeclarationNode } from "@typespec/compiler/ast";
import type { PyType, PyTypeParam } from "../ir.js";
import type { CollectContext } from "./context.js";
import { isAnonymousModel, lookupEntry, toPyType, unionOf } from "./type-expr.js";

/**
 * What the checker knows of a template parameter. The compiler sets `constraint` and `default` on the parameter's
 * type, but does not declare them.
 */
interface CheckedParameter {
  constraint?: { type?: Type };
  default?: { entityKind?: string };
}

/**
 * Whether a constraint takes a value: `valueof string`, alone or as an option of a union. It is read from the syntax,
 * since asking the checker for the type of such a parameter reports it as a value used as a type.
 */
function takesValue(constraint: Expression | undefined): boolean {
  if (constraint === undefined) return false;
  if (constraint.kind === SyntaxKind.ValueOfExpression) return true;
  return constraint.kind === SyntaxKind.UnionExpression && constraint.options.some(takesValue);
}

/**
 * The types a value constraint allows, one per option: `valueof string` is `string`, and `string | valueof int32` is
 * both. A value option is read through its target, since the checker reports a value asked for as a type.
 */
function valueConstraintTypes(ctx: CollectContext, constraint: Expression): Type[] {
  if (constraint.kind === SyntaxKind.ValueOfExpression) {
    return [ctx.program.checker.getTypeForNode(constraint.target)];
  }
  if (constraint.kind === SyntaxKind.UnionExpression) {
    return constraint.options.flatMap((option) => valueConstraintTypes(ctx, option));
  }
  return [ctx.program.checker.getTypeForNode(constraint)];
}

/** The members of a constraint: the variants of a union expression, or the type itself. */
function constraintMembers(ctx: CollectContext, type: Type): Type[] {
  if (type.kind !== "Union" || lookupEntry(ctx, type) !== undefined) return [type];
  return [...type.variants.values()].flatMap((variant) => constraintMembers(ctx, variant.type));
}

/** Whether a type is the built-in `numeric`, which is `decimal.Decimal` in Python. */
function isNumericScalar(ctx: CollectContext, type: Type): type is Scalar {
  return type.kind === "Scalar" && type.name === "numeric" && !ctx.isProject(type);
}

/** Whether a Python type names a type parameter, at any depth. */
function namesTypeParam(type: PyType): boolean {
  switch (type.kind) {
    case "var":
      return true;
    case "con":
      return type.args.some(namesTypeParam);
    case "list":
      return namesTypeParam(type.elem);
    case "dict":
      return namesTypeParam(type.key) || namesTypeParam(type.value);
    case "tuple":
    case "union":
      return type.items.some(namesTypeParam);
    default:
      return false;
  }
}

/**
 * Why a constraint has no Python bound, read from its TypeSpec type. A bound is a class or a union of classes that every
 * argument is a subclass of, so an object type and `numeric` cannot be one.
 */
function unboundable(ctx: CollectContext, constraint: NonNullable<CheckedParameter["constraint"]>): string | undefined {
  const members = constraint.type === undefined ? [] : constraintMembers(ctx, constraint.type);
  if (members.some(isAnonymousModel)) return "is an object type, which has no Python class";
  if (members.some((member) => isNumericScalar(ctx, member))) {
    return "is numeric, whose Python type is not a base class of int or float";
  }
  return undefined;
}

/**
 * The bound of a parameter that takes a value. Its arguments are literal types, which are subtypes of the Python type of
 * the value, so the bound is that type: `valueof string` is `str`. A `numeric` or object value type has no bound.
 */
function valueBoundOf(ctx: CollectContext, node: TemplateParameterDeclarationNode): PyType | undefined {
  const types = valueConstraintTypes(ctx, node.constraint as Expression);
  const members = types.flatMap((type) => constraintMembers(ctx, type));
  if (members.some(isAnonymousModel) || members.some((member) => isNumericScalar(ctx, member))) {
    ctx.report("unsupported-constraint", node, {
      name: node.id.sv,
      reason: "takes a value of an object or numeric type, which has no Python class",
    });
    return undefined;
  }
  const bounds: PyType[] = [];
  for (const type of types) {
    const bound = toPyType(ctx, type);
    if (bound === undefined) return undefined;
    bounds.push(bound);
  }
  return unionOf(bounds);
}

/**
 * The bound of a template parameter, from its `extends` constraint. `null` when it has none: no constraint, or
 * `extends unknown`, which every type meets. `undefined` after an error has been reported.
 */
function boundOf(
  ctx: CollectContext,
  node: TemplateParameterDeclarationNode,
  constraint: CheckedParameter["constraint"],
): PyType | null | undefined {
  if (constraint === undefined) return null;
  const reason = unboundable(ctx, constraint);
  if (reason !== undefined) {
    ctx.report("unsupported-constraint", node, { name: node.id.sv, reason });
    return undefined;
  }
  const type = constraint.type;
  if (type === undefined || (type.kind === "Intrinsic" && type.name === "unknown")) return null;
  const bound = toPyType(ctx, type);
  if (bound === undefined) return undefined;
  // Python does not allow a bound that depends on another type parameter.
  if (namesTypeParam(bound)) {
    ctx.report("unsupported-constraint", node, {
      name: node.id.sv,
      reason: "names another template parameter, which a Python bound cannot",
    });
    return undefined;
  }
  return bound;
}

/**
 * The default of a parameter that takes a value, as the literal type of the value: `= 3` is `typing.Literal[3]`. `null`
 * when it has none. The default is read with the checker, which reports no diagnostic for a value default.
 */
function valueDefaultOf(ctx: CollectContext, node: TemplateParameterDeclarationNode): PyType | null | undefined {
  const checker = ctx.program.checker as unknown as { getTypeOrValueForNode(node: Node): unknown };
  const checked = checker.getTypeOrValueForNode(node) as { default?: { entityKind?: string; type?: Type } } | undefined;
  const fallback = checked?.default;
  if (fallback === undefined) return null;
  if (fallback.entityKind !== "Indeterminate" || fallback.type === undefined) {
    ctx.report("unsupported-type", node, { type: "A value default of a template parameter" });
    return undefined;
  }
  return toPyType(ctx, fallback.type);
}

/**
 * The type parameters of a declaration, with the bound and the default of each: `<T extends Pet = Dog>` is
 * `[T: Pet = Dog]`. A declaration the bounds and defaults refer to is a dependency of this one, like any type it names.
 * Returns `undefined` when a constraint or default has no Python form, after reporting why.
 *
 * It runs when every declaration has an entry, since a bound may name any of them. The docstring notes of a bound, such
 * as the range of an `int32`, are dropped: a type parameter has no docstring.
 */
export function convertTypeParams(ctx: CollectContext, declaration: Node): PyTypeParam[] | undefined {
  const nodes =
    (declaration as { templateParameters?: readonly TemplateParameterDeclarationNode[] }).templateParameters ?? [];
  const params: PyTypeParam[] = [];
  let failed = false;
  for (const node of nodes) {
    const param: PyTypeParam = { name: node.id.sv };
    params.push(param);
    if (takesValue(node.constraint)) {
      // A value parameter is a type parameter bounded by the type of the value. Its default is the literal of the value.
      const valueBound = valueBoundOf(ctx, node);
      if (valueBound === undefined) failed = true;
      else param.bound = valueBound;
      const value = valueDefaultOf(ctx, node);
      if (value === undefined) failed = true;
      else if (value !== null) param.default = value;
      continue;
    }
    // The checker's type of a parameter that takes a value reports it as a value used as a type, so it is read above.
    const checked = ctx.program.checker.getTypeForNode(node) as CheckedParameter;

    const bound = boundOf(ctx, node, checked.constraint);
    if (bound === undefined) failed = true;
    else if (bound !== null) param.bound = bound;

    if (checked.default !== undefined && checked.default.entityKind === "Type") {
      const fallback = toPyType(ctx, checked.default as Type);
      if (fallback === undefined) failed = true;
      else param.default = fallback;
    }
  }
  ctx.beginMember();
  return failed ? undefined : params;
}
