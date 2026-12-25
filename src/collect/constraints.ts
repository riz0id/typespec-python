import { isNumericType, isStringType, type ModelProperty, type Scalar, type Type } from "@typespec/compiler";
import { getItemBounds, getLengthBounds, getValueBounds, isSecretProperty, type Bound } from "../decorators.js";
import type { PyCheck } from "../ir.js";
import { isDecimalScalar } from "../scalars.js";
import type { CollectContext } from "./context.js";
import { isArrayOf, nullableInner, numericTypeOf } from "./type-expr.js";

/**
 * The decorators this module converts on a model property. `checkMember` leaves them to it. A bound the
 * property's type does not take is reported here, as `unsupported-decorator`.
 */
export const CONSTRAINT_DECORATORS: readonly string[] = [
  "minValue",
  "maxValue",
  "minValueExclusive",
  "maxValueExclusive",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "secret",
];

/** The constraints of one property, ready to spread into its IR. */
export interface PropertyConstraints {
  checks?: PyCheck[];
  secret?: boolean;
}

/** One bound of a property, in the order the checks run: a lower bound before an upper one. */
interface Slot {
  name: string;
  bound: Bound | undefined;
  subject: PyCheck["subject"];
  side: PyCheck["side"];
  exclusive: boolean;
  /** Whether the property's type takes this bound: a number for a value bound, a string or an array for a length. */
  applies: boolean;
}

/** The type a property's `T | null` is over, or the type itself. */
function innerOf(type: Type): Type | undefined {
  return type.kind === "Union" ? nullableInner(type) : type;
}

/**
 * The built-in scalar a property's type is at run time, looking through `T | null` and through any project scalar that
 * extends another, such as `scalar Age extends int32` or an `@extern_python` `scalar Cents extends int64`. The class of
 * an `@extern_python` scalar is taken to support the comparison or `len()` of the built-in it extends.
 */
function builtinScalarIn(ctx: CollectContext, type: Type): Scalar | undefined {
  const inner = innerOf(type);
  if (inner?.kind !== "Scalar") return undefined;
  let current: Scalar | undefined = inner;
  while (current !== undefined && ctx.isProject(current)) current = current.baseScalar;
  return current;
}

/** The built-in numeric scalar a property's type is at run time. */
function numericScalarOf(ctx: CollectContext, type: Type): Scalar | undefined {
  const scalar = builtinScalarIn(ctx, type);
  return scalar !== undefined && isNumericType(ctx.program, scalar) ? scalar : undefined;
}

/**
 * The constraints of a model property: its value bounds (`@minValue`, `@maxValue`, and the exclusive forms),
 * its length or item bounds, and `@secret`. A bound is checked only on a property whose type it suits, a
 * number for a value bound, a string for `@minLength`, and an array for `@minItems`. Any other bound, such
 * as a date, or one on a type parameter, is skipped with `unsupported-decorator`.
 */
export function convertConstraints(ctx: CollectContext, prop: ModelProperty): PropertyConstraints {
  const value = getValueBounds(ctx.program, prop);
  const length = getLengthBounds(ctx.program, prop);
  const items = getItemBounds(ctx.program, prop);

  const inner = innerOf(prop.type);
  const numeric = numericScalarOf(ctx, prop.type);
  // A `numeric`, `decimal` or `decimal128` field is a Decimal, so its bounds are written as Decimals too.
  const decimal = numeric !== undefined && isDecimalScalar(numeric.name, numericTypeOf(ctx));
  const string = builtinScalarIn(ctx, prop.type);
  const text = string !== undefined && isStringType(ctx.program, string);
  const array = inner?.kind === "Model" && isArrayOf(ctx, inner);
  const number = numeric !== undefined;

  // The compiler allows at most one lower and one upper bound of each kind on a property.
  const slots: Slot[] = [
    { name: "minValue", bound: value.min, subject: "value", side: "min", exclusive: false, applies: number },
    {
      name: "minValueExclusive",
      bound: value.minExclusive,
      subject: "value",
      side: "min",
      exclusive: true,
      applies: number,
    },
    { name: "minLength", bound: length.min, subject: "length", side: "min", exclusive: false, applies: text },
    { name: "minItems", bound: items.min, subject: "length", side: "min", exclusive: false, applies: array },
    { name: "maxValue", bound: value.max, subject: "value", side: "max", exclusive: false, applies: number },
    {
      name: "maxValueExclusive",
      bound: value.maxExclusive,
      subject: "value",
      side: "max",
      exclusive: true,
      applies: number,
    },
    { name: "maxLength", bound: length.max, subject: "length", side: "max", exclusive: false, applies: text },
    { name: "maxItems", bound: items.max, subject: "length", side: "max", exclusive: false, applies: array },
  ];

  const checks: PyCheck[] = [];
  for (const slot of slots) {
    if (slot.bound === undefined) continue;
    // A bound with no numeric value, such as a date, is reported here as well as one the type does not take.
    if (!slot.applies || slot.bound.value === undefined) {
      ctx.report("unsupported-decorator", prop, { name: slot.name });
      continue;
    }
    checks.push({
      subject: slot.subject,
      side: slot.side,
      exclusive: slot.exclusive,
      value: slot.bound.value.toString(),
      decimal: slot.subject === "value" && decimal,
    });
  }

  const constraints: PropertyConstraints = {};
  if (checks.length > 0) constraints.checks = checks;
  if (isSecretProperty(ctx.program, prop)) constraints.secret = true;
  return constraints;
}
