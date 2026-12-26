import {
  getMaxItemsAsNumeric,
  getMaxLengthAsNumeric,
  getMaxValueAsNumeric,
  getMaxValueExclusiveAsNumeric,
  getMaxValueExclusiveForScalar,
  getMaxValueForScalar,
  getMinItemsAsNumeric,
  getMinLengthAsNumeric,
  getMinValueAsNumeric,
  getMinValueExclusiveAsNumeric,
  getMinValueExclusiveForScalar,
  getMinValueForScalar,
  isErrorModel,
  isSecret,
  isTemplateDeclaration,
  Numeric,
  type DecoratorContext,
  type Enum,
  type EnumMember,
  type Model,
  type ModelProperty,
  type Program,
  type Type,
} from "@typespec/compiler";
import { decoratorNames, numericDecoratorArg, stringDecoratorArg, type Syntax } from "./collect/ast.js";
import { $lib } from "./lib.js";
import type { EnumBase } from "./names.js";

/**
 * `@python_name("name")` sets the Python name of a declaration or member. The name is stored as
 * written, on any target. The collector checks the target and the name: a target with no Python name
 * is reported there, and so is an invalid identifier, which also covers template declarations, whose
 * decorators never run. The decorator reports nothing itself, since the compiler runs it before any
 * emitter, so a report from here would bypass a diagnostic sink.
 */
export function $python_name(context: DecoratorContext, target: Type, name: string): void {
  context.program.stateMap($lib.stateKeys.pythonName).set(target, name);
}

/**
 * `@python_enum(Python.EnumBase.StrEnum)` sets the base class of an enum. The argument is a member of
 * `Python.EnumBase` (declared in `lib/main.tsp`), so the compiler checks it.
 */
export function $python_enum(context: DecoratorContext, target: Enum, base: EnumMember): void {
  context.program.stateMap($lib.stateKeys.pythonEnum).set(target, base.name);
}

/** The value a decorator stored for `target` under `key`, if any. */
function stateValue<T>(program: Program, key: StateKey, target: Type): T | undefined {
  return program.stateMap(key).get(target) as T | undefined;
}

/** The syntax of a declaration or member, when the target has one. */
function syntaxOf(target: Type): Syntax | undefined {
  return (target as { node?: unknown }).node as Syntax | undefined;
}

/** The Python base class of an enum: the one `@python_enum` names, or `Enum`. Enums take no template parameters, so no syntax is read. */
export function getPythonEnumBase(program: Program, target: Enum): EnumBase {
  return stateValue<EnumBase>(program, $lib.stateKeys.pythonEnum, target) ?? "Enum";
}

/**
 * Whether a model is an error: an `@error` model, or a model that extends one, as TypeSpec's `isErrorModel` has it.
 * Its class is an exception. A template's decorators never run, neither on the declaration nor on an instance that
 * names its parameters, so the `@error` of those is read from the syntax, as the other getters do.
 */
export function isErrorDeclaration(program: Program, target: Model): boolean {
  for (let current: Model | undefined = target; current !== undefined; current = current.baseModel) {
    if (isErrorModel(program, current)) return true;
    const templated = isTemplateDeclaration(current) || current.templateMapper !== undefined;
    if (templated && decoratorNames(syntaxOf(current)).includes("error")) return true;
  }
  return false;
}

/**
 * `@extern_python("module.Name")` marks a declaration as already implemented in Python. The path is
 * stored as written; it is parsed and checked by the collector, which also covers template
 * declarations whose decorators never run.
 */
export function $extern_python(context: DecoratorContext, target: Type, path: string): void {
  context.program.stateMap($lib.stateKeys.externPython).set(target, path);
}

/**
 * Whether a model has this decorator itself, written on its own syntax. `is` gives the copy every decorator of its
 * source, so a model's `@extern_python` or `@python_name` could come from a model it copies. Those name the source's
 * class, so a copy does not take them: it is a class of its own, with its own name. Other targets keep the decorators
 * the compiler gives them, since TypeSpec copies a copied property's decorators too.
 */
function hasOwnModelDecorator(target: Type, name: string): boolean {
  if (target.kind !== "Model") return true;
  // A template instance is written where its template is declared, so its own decorators are on that declaration.
  const declaration = (target as { templateNode?: unknown }).templateNode ?? syntaxOf(target);
  return decoratorNames(declaration).includes(name);
}

/**
 * The string a decorator gave the target, if the target has that decorator of its own. The value is the one the
 * decorator stored, or else the argument read from the syntax. A template declaration's decorators never run, so its
 * syntax is read, as the collector does.
 */
function ownString(program: Program, target: Type, decorator: string, key: StateKey): string | undefined {
  if (!hasOwnModelDecorator(target, decorator)) return undefined;
  const declaration = (target as { templateNode?: unknown }).templateNode ?? syntaxOf(target);
  return stateValue<string>(program, key, target) ?? stringDecoratorArg(declaration, decorator);
}

/** The path given with `@extern_python`, if the target has one. */
export function getExternPython(program: Program, target: Type): string | undefined {
  return ownString(program, target, "extern_python", $lib.stateKeys.externPython);
}

/** The name given with `@python_name`, if the target has one. */
export function getPythonName(program: Program, target: Type): string | undefined {
  return ownString(program, target, "python_name", $lib.stateKeys.pythonName);
}

/**
 * `@python_dataclass(Python.Mutability.Mutable)` makes a model's dataclass mutable. The argument is a member of
 * `Python.Mutability`, so the compiler checks it.
 */
export function $python_dataclass(context: DecoratorContext, target: Model, mutability: EnumMember): void {
  context.program.stateMap($lib.stateKeys.pythonDataclass).set(target, mutability.name);
}

/**
 * `@python_error(Python.InheritOrder.After)` sets where `builtins.Exception` goes among an error's bases. The argument is
 * a member of `Python.InheritOrder`, so the compiler checks it. Without it the order is `Before`.
 */
export function $python_error(context: DecoratorContext, target: Model, order?: EnumMember): void {
  if (order === undefined) return;
  context.program.stateMap($lib.stateKeys.pythonError).set(target, order.name);
}

/**
 * Where `builtins.Exception` goes among the bases of an error root, as its own `@python_error` sets it (a copy made with `is` takes none), or `undefined`
 * when it sets none, so the emitter option decides. A template declaration's decorators never run, so it has none.
 */
export function getPythonErrorOrder(program: Program, target: Model): "before" | "after" | undefined {
  if (!hasOwnModelDecorator(target, "python_error")) return undefined;
  const order = stateValue<string>(program, $lib.stateKeys.pythonError, target);
  return order === undefined ? undefined : order === "After" ? "after" : "before";
}

/**
 * `@python_str("{key}: {value}")` sets a model's `__str__` from a format string. The string is stored as written; the
 * collector parses it and checks each placeholder against the model's properties.
 */
export function $python_str(context: DecoratorContext, target: Model, format: string): void {
  context.program.stateMap($lib.stateKeys.pythonStr).set(target, format);
}

/**
 * The format string given with `@python_str`, if the model has one of its own. A template declaration's decorators never
 * run, so its syntax is read instead, as the collector does. A copy made with `is` takes none, as with `@python_name`.
 */
export function getPythonStr(program: Program, target: Model): string | undefined {
  return ownString(program, target, "python_str", $lib.stateKeys.pythonStr);
}

/**
 * `@flatten` or `@flatten(":")` writes a model that is the value of a query parameter as one query parameter per
 * field. The separator is stored as written, `"."` without one. The collector checks it, and the model's fields where
 * the model is used.
 */
export function $flatten(context: DecoratorContext, target: Model, separator?: string): void {
  context.program.stateMap($lib.stateKeys.flatten).set(target, separator ?? ".");
}

/**
 * The separator of a `@flatten` model, between a query parameter's name and a field's, or `undefined` for a model that
 * is not flattened. A copy made with `is` is flattened as its source is, since this is how the model is written, as
 * with `@error`. A template's decorators never run, neither on the declaration nor on an instance that names its
 * parameters, so the syntax of those is read, along the models each is copied from.
 */
export function getFlatten(program: Program, target: Model): string | undefined {
  const stored = stateValue<string>(program, $lib.stateKeys.flatten, target);
  if (stored !== undefined) return stored;
  for (let current: Model | undefined = target; current !== undefined; current = current.sourceModel) {
    const declaration = (current as { templateNode?: unknown }).templateNode ?? syntaxOf(current);
    if (decoratorNames(declaration).includes("flatten")) return stringDecoratorArg(declaration, "flatten") ?? ".";
  }
  return undefined;
}

/**
 * Whether a model's own `@python_dataclass` makes its dataclass frozen, or `undefined` when it sets none. A template
 * declaration's decorators never run, and its instances do not give the declaration's class a setting, so neither
 * has one. A copy made with `is` takes none either, as with `@python_name`: its class is its own.
 */
export function getPythonDataclassFrozen(program: Program, target: Model): boolean | undefined {
  if (isTemplateDeclaration(target) || (target as { templateMapper?: unknown }).templateMapper !== undefined) {
    return undefined;
  }
  if (!hasOwnModelDecorator(target, "python_dataclass")) return undefined;
  const mutability = stateValue<string>(program, $lib.stateKeys.pythonDataclass, target);
  return mutability === undefined ? undefined : mutability === "Frozen";
}

/**
 * A bound a decorator sets on a model property. `value` is its exact number, or absent when the bound is not
 * numeric, such as a date or a time.
 */
export interface Bound {
  value?: Numeric;
}

/** The compiler's readers of one bound: its exact number, and for a value bound, its non-numeric value. */
interface BoundReaders {
  exact: (program: Program, target: Type) => Numeric | undefined;
  nonNumeric?: (program: Program, target: Type) => unknown;
}

const VALUE_READERS: Record<"minValue" | "maxValue" | "minValueExclusive" | "maxValueExclusive", BoundReaders> = {
  minValue: { exact: getMinValueAsNumeric, nonNumeric: getMinValueForScalar },
  maxValue: { exact: getMaxValueAsNumeric, nonNumeric: getMaxValueForScalar },
  minValueExclusive: { exact: getMinValueExclusiveAsNumeric, nonNumeric: getMinValueExclusiveForScalar },
  maxValueExclusive: { exact: getMaxValueExclusiveAsNumeric, nonNumeric: getMaxValueExclusiveForScalar },
};

const LENGTH_READERS: Record<"minLength" | "maxLength", BoundReaders> = {
  minLength: { exact: getMinLengthAsNumeric },
  maxLength: { exact: getMaxLengthAsNumeric },
};

const ITEM_READERS: Record<"minItems" | "maxItems", BoundReaders> = {
  minItems: { exact: getMinItemsAsNumeric },
  maxItems: { exact: getMaxItemsAsNumeric },
};

/**
 * The bound a decorator set on a model property, if it has one. The compiler stores a bound once its decorator
 * has run. A template declaration's decorators never run, so its bound is read from the syntax: a numeric
 * argument is read exactly, and a decorator with any other argument is reported as present, without a value.
 */
function readBound(program: Program, target: ModelProperty, name: string, readers: BoundReaders): Bound | undefined {
  const exact = readers.exact(program, target);
  if (exact !== undefined) return { value: exact };
  // A bound that is not numeric is stored too, so it is still reported as a bound.
  if (readers.nonNumeric?.(program, target) !== undefined) return {};

  const syntax = syntaxOf(target);
  const written = numericDecoratorArg(syntax, name);
  if (written !== undefined) return { value: Numeric(written) };
  return decoratorNames(syntax).includes(name) ? {} : undefined;
}

/**
 * The value bounds of a model property: `@minValue` and `@maxValue`, and their exclusive forms. Each bound
 * is read exactly, and the compiler checks it against the property's type.
 */
export function getValueBounds(
  program: Program,
  target: ModelProperty,
): {
  min?: Bound;
  max?: Bound;
  minExclusive?: Bound;
  maxExclusive?: Bound;
} {
  return {
    min: readBound(program, target, "minValue", VALUE_READERS.minValue),
    max: readBound(program, target, "maxValue", VALUE_READERS.maxValue),
    minExclusive: readBound(program, target, "minValueExclusive", VALUE_READERS.minValueExclusive),
    maxExclusive: readBound(program, target, "maxValueExclusive", VALUE_READERS.maxValueExclusive),
  };
}

/** The length bounds of a string property: `@minLength` and `@maxLength`. */
export function getLengthBounds(program: Program, target: ModelProperty): { min?: Bound; max?: Bound } {
  return {
    min: readBound(program, target, "minLength", LENGTH_READERS.minLength),
    max: readBound(program, target, "maxLength", LENGTH_READERS.maxLength),
  };
}

/** The item bounds of an array property: `@minItems` and `@maxItems`. */
export function getItemBounds(program: Program, target: ModelProperty): { min?: Bound; max?: Bound } {
  return {
    min: readBound(program, target, "minItems", ITEM_READERS.minItems),
    max: readBound(program, target, "maxItems", ITEM_READERS.maxItems),
  };
}

/** Whether a model property has `@secret`. A template declaration's decorators never run, so its syntax is read too. */
export function isSecretProperty(program: Program, target: ModelProperty): boolean {
  return isSecret(program, target) || decoratorNames(syntaxOf(target)).includes("secret");
}

type StateKey = (typeof $lib.stateKeys)[keyof typeof $lib.stateKeys];
