import {
  isTemplateDeclaration,
  walkPropertiesInherited,
  type Model,
  type ModelProperty,
  type Scalar,
  type Type,
} from "@typespec/compiler";
import type { Node } from "@typespec/compiler/ast";
import {
  getExternPython,
  getFlatten,
  getPythonDataclassFrozen,
  getPythonErrorOrder,
  getPythonStr,
  isErrorDeclaration,
} from "../decorators.js";
import type { PyDataclass, PyDecl, PyDefault, PyField, PyType } from "../ir.js";
import { decoratorNames, docWithNotes } from "./ast.js";
import { checkMember } from "./checks.js";
import type { CollectContext, Entry } from "./context.js";
import { docOf } from "./docs.js";
import { CONSTRAINT_DECORATORS, convertConstraints } from "./constraints.js";
import { valueLevelName } from "./naming.js";
import { convertStr } from "./str.js";
import { encodingOf, importsHttp, WIRE_DECORATORS, wireOf } from "./wire.js";
import {
  builtinScalarOf,
  elementOf,
  isAnonymousModel,
  isArrayOf,
  isDecimalType,
  isGeneratedScalar,
  isRecordOf,
  lookupEntry,
  nullableInner,
  optional,
  toPyType,
} from "./type-expr.js";

/**
 * Whether a model has an indexer: its own, copied by `is` or a spread, or inherited through `extends`. An indexer
 * comes from `Record<T>` or `Array<T>`, and a dataclass has no field for it.
 */
function hasIndexer(model: Model): boolean {
  for (let current: Model | undefined = model; current !== undefined; current = current.baseModel) {
    if (current.indexer !== undefined) return true;
  }
  return false;
}

/**
 * Features that have no Python counterpart inside a model. A model copied with `is` or a spread is flattened into its
 * own fields, and `extends` is inheritance (see `inheritedModel`). An indexer has no dataclass form, so a model that
 * has one is reported rather than having it dropped.
 */
function reportModelFeatures(ctx: CollectContext, model: Model): void {
  if (hasIndexer(model)) {
    ctx.report("unsupported-feature", model, {
      feature: "A model with an indexer, such as a Record<T> copied with is, extends or a spread",
    });
  }
}

/** A default value as TypeSpec holds it. */
type DefaultValue = NonNullable<ModelProperty["defaultValue"]>;

/** The word a diagnostic uses for a dataclass's setting. */
function frozenWord(frozen: boolean): string {
  return frozen ? "frozen" : "mutable";
}

/** Whether the emitter writes the class of a model: a model of this project that is not `@extern_python`. */
function isGenerated(ctx: CollectContext, model: Model): boolean {
  return ctx.isProject(model) && getExternPython(ctx.program, model) === undefined;
}

/** The project default for a model with no `@python_dataclass` of its own and no base that decides it: the option. */
function defaultFrozen(ctx: CollectContext): boolean {
  return ctx.options["dataclass-mutability"] !== "mutable";
}

/**
 * Whether a model's dataclass is frozen, or `undefined` when the emitter does not write the class and so cannot tell.
 * An error is never frozen. For a plain model its own `@python_dataclass` decides it. Without one, a model that
 * extends another takes the base's setting, since a class must agree with its base, and otherwise the class takes the
 * project default.
 */
function frozenOf(ctx: CollectContext, model: Model): boolean | undefined {
  if (!isGenerated(ctx, model)) return undefined;
  if (isErrorDeclaration(ctx.program, model)) return false;
  const own = getPythonDataclassFrozen(ctx.program, model);
  if (own !== undefined) return own;
  return model.baseModel === undefined ? defaultFrozen(ctx) : (frozenOf(ctx, model.baseModel) ?? defaultFrozen(ctx));
}

/** Whether a type is `never`, which a property of that type does not have. */
function isNeverType(type: Type): boolean {
  return type.kind === "Intrinsic" && type.name === "never";
}

/**
 * Whether a base class declares a field of this name: a property of the base's chain that is not `never`. A `never`
 * property is not a field, so it declares none.
 */
function declaresField(base: Model, name: string): boolean {
  return [...walkPropertiesInherited(base)].some((p) => p.name === name && !isNeverType(p.type));
}

/** An array default, `#[...]`, and an object default, `#{...}`, as TypeSpec holds them. */
type ArrayDefault = Extract<DefaultValue, { valueKind: "ArrayValue" }>;
type ObjectDefault = Extract<DefaultValue, { valueKind: "ObjectValue" }>;

/** Report a default with no Python form, and return `undefined`. */
function unsupportedDefault(ctx: CollectContext, prop: ModelProperty, feature: string): undefined {
  ctx.report("unsupported-feature", prop, { feature });
  return undefined;
}

/**
 * Where a value is written, which decides what a value with no Python form does. `unsupported` is told why, and
 * returns `undefined`. `owner` is the model a default's property is declared in, whose class the default cannot
 * construct; a value that is not a default has none.
 */
export interface ValueSite {
  unsupported(feature: string): undefined;
  owner?: Model;
}

/** The site of a property's default: a value with no Python form is reported on the property. */
function defaultSite(ctx: CollectContext, prop: ModelProperty, owner: Model): ValueSite {
  return { unsupported: (feature) => unsupportedDefault(ctx, prop, feature), owner };
}

/** The type a default is checked against once `null` is taken out of `T | null`. Any other union has none. */
function withoutNull(type: Type): Type | undefined {
  return type.kind === "Union" ? nullableInner(type) : type;
}

/**
 * A string, number or boolean default as a value of its scalar. A scalar the emitter writes is a `typing.NewType`, which
 * a type checker takes only through a call, so the value is wrapped once for each such scalar from the built-in type up:
 * for `scalar B extends A` and `scalar A extends string` it is `B(A("x"))`. The scalar is the one the compiler chose for
 * the value, or the expected type when it chose none.
 */
function scalarValue(
  ctx: CollectContext,
  scalar: Scalar | undefined,
  expected: Type,
  inner: PyDefault,
): PyDefault | undefined {
  const target = withoutNull(expected);
  const chain: Scalar[] = [];
  let current = scalar ?? (target?.kind === "Scalar" ? target : undefined);
  // A scalar that extends `boolean` is an alias of `bool`, which takes the plain value.
  if (current !== undefined && builtinScalarOf(ctx, current)?.name === "boolean") return inner;
  for (; current !== undefined && isGeneratedScalar(ctx, current); current = current.baseScalar) chain.push(current);
  let wrapped = inner;
  for (const link of chain.reverse()) {
    const type = toPyType(ctx, link);
    if (type?.kind !== "con") return undefined;
    wrapped = { kind: "call", type, value: wrapped };
  }
  return wrapped;
}

/**
 * The Python value of a TypeSpec value: a property's default, or a value of an `@opExample`. `expected` is the TypeSpec
 * type the value must fit: the property's type, or the element type, value type or property type inside a collection or
 * object. A number is kept as its exact text, and a `decimal` type takes a `decimal.Decimal`. A value with no Python
 * form is given to the site, and `undefined` is returned.
 */
export function convertValue(
  ctx: CollectContext,
  site: ValueSite,
  value: DefaultValue,
  expected: Type,
): PyDefault | undefined {
  switch (value.valueKind) {
    case "StringValue":
      return scalarValue(ctx, value.scalar, expected, { kind: "str", value: value.value });
    case "NumericValue":
      return scalarValue(
        ctx,
        value.scalar,
        expected,
        isDecimalType(ctx, expected)
          ? { kind: "decimal", text: value.value.toString() }
          : { kind: "number", text: value.value.toString() },
      );
    case "BooleanValue":
      return scalarValue(ctx, value.scalar, expected, { kind: "bool", value: value.value });
    case "NullValue":
      return { kind: "none" };
    case "EnumValue": {
      const enumType = toPyType(ctx, value.value.enum);
      const name = valueLevelName(ctx, value.value, value.value.name);
      if (enumType?.kind !== "con" || name === undefined) return undefined;
      return { kind: "member", enum: enumType, name };
    }
    case "ArrayValue":
      return convertArray(ctx, site, value, expected);
    case "ObjectValue":
      return convertObject(ctx, site, value, expected);
    default:
      return site.unsupported(
        "A default value that is not a string, number, boolean, null, enum member, array or object",
      );
  }
}

/**
 * An array default of a tuple type, which is a Python tuple. Each item is converted against the type at its position.
 */
function convertTupleDefault(
  ctx: CollectContext,
  site: ValueSite,
  value: ArrayDefault,
  types: readonly Type[],
): PyDefault | undefined {
  const items: PyDefault[] = [];
  for (const [i, item] of value.values.entries()) {
    const type = types[i];
    if (type === undefined) return site.unsupported("An array default with more items than its tuple type");
    const converted = convertValue(ctx, site, item, type);
    if (converted === undefined) return undefined;
    items.push(converted);
  }
  return { kind: "tuple", items };
}

/**
 * An array default. For an array, each item is converted against the element type, so a `decimal[]` takes decimals.
 * For a tuple it is a Python tuple.
 */
function convertArray(
  ctx: CollectContext,
  site: ValueSite,
  value: ArrayDefault,
  expected: Type,
): PyDefault | undefined {
  const target = withoutNull(expected);
  if (target?.kind === "Tuple") return convertTupleDefault(ctx, site, value, target.values);
  if (target?.kind !== "Model" || !isArrayOf(ctx, target)) {
    return site.unsupported(
      "An array default of a type that is not an array or a tuple, such as a union other than `T | null`",
    );
  }
  const elem = elementOf(target);
  if (elem === undefined) return site.unsupported("An array default of an array with no element type");
  const items: PyDefault[] = [];
  for (const item of value.values) {
    const converted = convertValue(ctx, site, item, elem);
    if (converted === undefined) return undefined;
    items.push(converted);
  }
  return { kind: "list", items };
}

/**
 * An object default. For a `Record<T>` it is a dict, and each value is converted against `T`. For a model it is a call
 * of the model's class with keyword arguments, one per property the object sets, converted against that property's type.
 * A model that is not generated, or the model the property is declared in, has no such call and is reported.
 */
function convertObject(
  ctx: CollectContext,
  site: ValueSite,
  value: ObjectDefault,
  expected: Type,
): PyDefault | undefined {
  const target = withoutNull(expected);
  if (target?.kind !== "Model" || isAnonymousModel(target)) {
    return site.unsupported("An object default of a type that is not a named model or a Record");
  }
  if (isRecordOf(ctx, target)) return convertRecord(ctx, site, value, target);

  if (!ctx.isProject(target) || getExternPython(ctx.program, target) !== undefined) {
    return site.unsupported("An object default of a model that is not generated, such as an @extern_python model");
  }
  const self = lookupEntry(ctx, target);
  if (site.owner !== undefined && self !== undefined && self === lookupEntry(ctx, site.owner)) {
    return site.unsupported("An object default that constructs the model it is a property of");
  }
  const klass = toPyType(ctx, target);
  if (klass?.kind !== "con") return undefined;

  const args: { name: string; value: PyDefault }[] = [];
  for (const [key, entry] of value.properties) {
    const field = [...walkPropertiesInherited(target)].find((p) => p.name === key);
    if (field === undefined) {
      return site.unsupported("An object default that sets a property the model does not declare");
    }
    if (isNeverType(field.type)) {
      return site.unsupported("An object default that sets a property of type never");
    }
    const name = valueLevelName(ctx, field, key);
    if (name === undefined) return undefined;
    const converted = convertValue(ctx, site, entry.value, field.type);
    if (converted === undefined) return undefined;
    args.push({ name, value: converted });
  }
  return { kind: "object", type: klass, args };
}

/** An object default of a `Record<T>`: a dict, with each value converted against `T`. */
function convertRecord(
  ctx: CollectContext,
  site: ValueSite,
  value: ObjectDefault,
  record: Model,
): PyDefault | undefined {
  const elem = elementOf(record);
  if (elem === undefined) return site.unsupported("An object default of a Record with no value type");
  const entries: { key: string; value: PyDefault }[] = [];
  for (const [key, entry] of value.properties) {
    const converted = convertValue(ctx, site, entry.value, elem);
    if (converted === undefined) return undefined;
    entries.push({ key, value: converted });
  }
  return { kind: "dict", entries };
}

/**
 * What a default node refers to, when it is a template parameter. The checker's type of a parameter that takes a value
 * is reported as a value used as a type, so it is read with `getTypeOrValueForNode`, as `valueDefaultOf` does.
 */
function referencedParam(
  ctx: CollectContext,
  node: Node,
): { kind: string; node?: { id?: { sv?: string } } } | undefined {
  const checker = ctx.program.checker as unknown as { getTypeOrValueForNode(node: Node): unknown };
  return checker.getTypeOrValueForNode(node) as { kind: string; node?: { id?: { sv?: string } } } | undefined;
}

/**
 * The Python type of a property of a template declaration whose default is a template parameter, such as
 * `kind: string = K`: the parameter, `K`. `undefined` for any other property.
 */
function templateParamDefault(ctx: CollectContext, prop: ModelProperty): PyType | undefined {
  const node = prop.node as { default?: Node } | undefined;
  if (prop.defaultValue !== undefined || node?.default === undefined) return undefined;
  const target = referencedParam(ctx, node.default);
  const name = target?.node?.id?.sv;
  if (target?.kind !== "TemplateParameter" || name === undefined) return undefined;
  return { kind: "var", name };
}

/** Whether a type is an instance of a template that defaults a property to one of its parameters. */
function readsTemplateParam(ctx: CollectContext, type: Type): type is Model {
  if (type.kind !== "Model" || (type as { templateMapper?: unknown }).templateMapper === undefined) return false;
  const declaration = type.node as { properties?: Iterable<ModelProperty["node"]> } | undefined;
  return [...(declaration?.properties ?? [])].some((p) => {
    const node = p as { default?: Node } | undefined;
    if (node?.default === undefined) return false;
    return referencedParam(ctx, node.default)?.kind === "TemplateParameter";
  });
}

/**
 * The `ClassVar` of a property whose type is an instance of a template with a parameter default: the instance, with
 * each of its properties' values. `undefined` after reporting a property with no value.
 */
function classVarDefault(
  ctx: CollectContext,
  prop: ModelProperty,
  instance: Model,
): { type: PyType; value: PyDefault } | undefined {
  const klass = toPyType(ctx, instance);
  if (klass?.kind !== "con") return undefined;
  const args: { name: string; value: PyDefault }[] = [];
  for (const field of instance.properties.values()) {
    if (field.defaultValue === undefined) {
      unsupportedDefault(ctx, prop, "An instance of a template whose property has no value");
      return undefined;
    }
    const name = valueLevelName(ctx, field, field.name);
    if (name === undefined) return undefined;
    const value = convertValue(ctx, defaultSite(ctx, prop, instance), field.defaultValue, field.type);
    if (value === undefined) return undefined;
    args.push({ name, value });
  }
  return { type: klass, value: { kind: "object", type: klass, args } };
}

/**
 * The fields of a model, converted. The model's own properties come first, including those copied
 * by a spread, then the properties it inherits through `extends`, nearest base first. A name that
 * two different properties share is a `name-clash`. Returns `undefined` when a field cannot be
 * converted, after reporting why.
 *
 * `base` is the model it extends, whose class the model's class inherits from. The properties the model
 * does not declare itself are `inherited`: they are checked here, but not declared again. A property of a
 * base the emitter does not write, such as an `@extern_python` one, is left out: that class owns it.
 */
export function convertFields(ctx: CollectContext, model: Model, module: string, base?: Model): PyField[] | undefined {
  reportModelFeatures(ctx, model);

  const fields: PyField[] = [];
  const origins = new Map<string, number>();
  const decorators = importsHttp(ctx.program) ? [...CONSTRAINT_DECORATORS, ...WIRE_DECORATORS] : CONSTRAINT_DECORATORS;
  let failed = false;
  for (const prop of walkPropertiesInherited(model)) {
    const inherited = base !== undefined && model.properties.get(prop.name) !== prop;
    if (inherited && prop.model !== undefined && !isGenerated(ctx, prop.model)) continue;
    ctx.beginMember();
    checkMember(ctx, prop.node, decorators);
    // A property of type `never` means the model does not have it, so the emitter writes no field for it. Python cannot
    // remove a field its base class declares, so a `never` that redeclares one of those is reported instead.
    if (isNeverType(prop.type)) {
      if (base !== undefined && model.properties.get(prop.name) === prop && declaresField(base, prop.name)) {
        ctx.report("unsupported-feature", prop, {
          feature: "A property of type never that redeclares an inherited property",
        });
        failed = true;
      }
      continue;
    }
    const name = valueLevelName(ctx, prop, prop.name);
    const constraints = convertConstraints(ctx, prop);
    // A default that reads a template parameter, `kind: string = K`, is not a Python default. The declaration types the
    // property by that parameter and has no default; an instance of it is a `ClassVar` holding the instance.
    const paramDefault = isTemplateDeclaration(model) ? templateParamDefault(ctx, prop) : undefined;
    const instance = !isTemplateDeclaration(model) && readsTemplateParam(ctx, prop.type) ? prop.type : undefined;
    if (instance !== undefined) {
      const classVar = classVarDefault(ctx, prop, instance);
      if (name === undefined || classVar === undefined) {
        failed = true;
        continue;
      }
      const origin = ctx.originOf(prop);
      const seen = origins.get(name);
      if (seen !== undefined) {
        if (seen !== origin) {
          ctx.report("name-clash", prop, { level: "value-level", name, module });
          failed = true;
        }
        continue;
      }
      origins.set(name, origin);
      fields.push({ name, type: classVar.type, optional: false, default: classVar.value, classVar: true, inherited });
      continue;
    }
    const inner = paramDefault ?? toPyType(ctx, prop.type);
    if (name === undefined || inner === undefined) {
      failed = true;
      continue;
    }
    // Only the HTTP runtime reads an encoding, as it does a wire name.
    const encode = importsHttp(ctx.program) ? encodingOf(ctx, prop.type, prop, prop) : null;
    if (encode === undefined) {
      failed = true;
      continue;
    }
    const defaultValue =
      prop.defaultValue === undefined
        ? undefined
        : convertValue(ctx, defaultSite(ctx, prop, model), prop.defaultValue, prop.type);
    if (prop.defaultValue !== undefined && defaultValue === undefined) {
      failed = true;
      continue;
    }
    // Two properties with one origin are the same property, so they may share a name.
    const origin = ctx.originOf(prop);
    const seen = origins.get(name);
    if (seen !== undefined) {
      if (seen !== origin) {
        ctx.report("name-clash", prop, { level: "value-level", name, module });
        failed = true;
      }
      continue;
    }
    origins.set(name, origin);
    fields.push({
      name,
      type: prop.optional ? optional(inner) : inner,
      optional: prop.optional,
      default: defaultValue,
      doc: docWithNotes(docOf(ctx, prop, prop.node), [...new Set(ctx.pendingNotes)]),
      ...constraints,
      inherited,
      ...wireOf(ctx.program, prop, name),
      ...(encode === null ? {} : { encode }),
    });
  }
  return failed ? undefined : fields;
}

/**
 * Convert a model to a dataclass, and record what it refers to. `extends` is inheritance: the class is a subclass of
 * its base's class, whether the emitter writes that class or not. An error is an exception. The first error of an
 * `extends` chain is the root: it inherits from `builtins.Exception`, and from its base after it when it has one.
 */
export function convertModel(ctx: CollectContext, entry: Entry, model: Model): PyDecl[] | undefined {
  const base = model.baseModel;
  const fields = convertFields(ctx, model, entry.module, base);
  if (fields === undefined) return undefined;
  const decl: PyDataclass = {
    kind: "dataclass",
    name: entry.name,
    params: entry.typeParams,
    fields,
    doc: docWithNotes(docOf(ctx, model, model.node), [], entry.deprecated),
    exported: entry.exported,
  };
  if (isErrorDeclaration(ctx.program, model)) {
    decl.exception = true;
    if (base === undefined || !isErrorDeclaration(ctx.program, base)) {
      decl.errorRoot = true;
      // `@python_error` on the model, else the option, which is `before` by default.
      decl.errorOrder =
        getPythonErrorOrder(ctx.program, model) ??
        (ctx.options["error-inherit-order"] === "after" ? "after" : "before");
    }
  }
  // `@python_dataclass` sets the class of a plain model. An error is never frozen, and a template's decorators never run.
  const written = decoratorNames(model.node);
  if (written.includes("python_dataclass") && (decl.exception || isTemplateDeclaration(model))) {
    ctx.report("unsupported-decorator", model, { name: "python_dataclass" });
  }
  // `@python_error` orders the bases of an error root. On any other model, or a template declaration, it has no effect.
  if (written.includes("python_error") && (!decl.errorRoot || isTemplateDeclaration(model))) {
    ctx.report("unsupported-decorator", model, { name: "python_error" });
  }
  // A class must agree with its base. The setting of a base the emitter does not write is not known, so it is not checked.
  const baseFrozen = base === undefined ? undefined : frozenOf(ctx, base);
  if (decl.exception) {
    if (baseFrozen === true) {
      ctx.report("invalid-error-base", model, { model: entry.name, base: base?.name ?? "" });
      return undefined;
    }
  } else {
    const own = getPythonDataclassFrozen(ctx.program, model);
    if (own !== undefined && baseFrozen !== undefined && own !== baseFrozen) {
      ctx.report("invalid-python-dataclass", model, {
        model: entry.name,
        own: frozenWord(own),
        base: base?.name ?? "",
        inherited: frozenWord(baseFrozen),
      });
      return undefined;
    }
    decl.frozen = own ?? baseFrozen ?? defaultFrozen(ctx);
  }
  if (base !== undefined) {
    const baseType = toPyType(ctx, base);
    // A base with no class, such as a `Record<T>`, has been reported as it was met.
    if (baseType?.kind !== "con") return undefined;
    decl.base = baseType;
    entry.base = lookupEntry(ctx, base)?.id;
    // A property that the model declares again replaces the inherited one, so the base's checks must not run on it.
    // The `__post_init__` of a base the emitter does not write is left in place.
    if (isGenerated(ctx, base)) {
      const inheritedNames = new Set([...walkPropertiesInherited(base)].map((p) => p.name));
      decl.redeclares = [...model.properties.keys()].some((name) => inheritedNames.has(name));
    }
  }
  // A flattened field is named `<parameter><separator><field>`, which an empty separator would run together.
  if (importsHttp(ctx.program) && getFlatten(ctx.program, model) === "") {
    ctx.report("invalid-flatten", model, { model: entry.name, reason: "its separator is empty" });
    return undefined;
  }
  // `@python_str` sets the class's `__str__` from its format. A template declaration's format is read from its syntax.
  const format = getPythonStr(ctx.program, model);
  if (format !== undefined) {
    const str = convertStr(ctx, model, entry.name, format, fields);
    if (str === undefined) return undefined;
    decl.str = str;
  }
  return [decl];
}
