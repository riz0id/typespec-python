import {
  isTemplateDeclaration,
  type Enum,
  type Interface,
  type Model,
  type Namespace,
  type Program,
  type Scalar,
  type Union,
} from "@typespec/compiler";
import type { PythonEmitterOptions } from "../lib.js";
import { getExternPython, getPythonName } from "../decorators.js";
import { parseExternPath } from "../extern.js";
import { decoratorNames, deprecatedMessage, isInternal, templateParamNames } from "./ast.js";
import { checkDeclarationDirectives, checkDecorators, checkPythonNameTargets } from "./checks.js";
import { CollectContext, type DiagnosticSink, type Entry } from "./context.js";
import { convertAlias, declareAlias, findAliasSites, type AliasSite } from "./alias.js";
import { convertEnum } from "./enum.js";
import {
  finishClients,
  HTTP_INTERFACE_DECORATORS,
  httpOperationsOf,
  httpRuntimeDeclarations,
  isAuthScheme,
} from "./http.js";
import { convertInterface } from "./interface.js";
import { convertModel } from "./model.js";
import { typeLevelName } from "./naming.js";
import { convertTypeParams } from "./params.js";
import { convertScalar } from "./scalar.js";
import { convertUnion } from "./union.js";
import { importsHttp } from "./wire.js";

/** A conversion to run once every declaration has an entry. */
type Conversion = (ctx: CollectContext) => void;

/** A declaration that may be marked `@extern_python`. */
type Declared = Model | Enum | Union | Interface | Scalar;

/** The syntax node of a declaration. */
type DeclaredNode = NonNullable<Declared["node"]>;

/**
 * Decorators with a meaning on this kind of declaration only: `@python_enum` on an enum, `@error` on a model, and
 * `@route` on the interface of an HTTP client.
 */
function declarationDecorators(ctx: CollectContext, type: Model | Enum | Union | Interface): readonly string[] {
  switch (type.kind) {
    case "Enum":
      return ["python_enum"];
    case "Model":
      // `@flatten` says how a client writes a query parameter, so it means something only with `@typespec/http`.
      return [
        "error",
        "python_dataclass",
        "python_error",
        "python_str",
        ...(importsHttp(ctx.program) ? ["flatten"] : []),
      ];
    case "Interface":
      return httpOperationsOf(ctx, type) === undefined ? [] : HTTP_INTERFACE_DECORATORS;
    default:
      return [];
  }
}

/** Template parameter names. Their constraints and defaults are converted with the declaration, by `convertTypeParams`. */
function templateParams(type: Model | Enum | Union | Interface): string[] {
  return isTemplateDeclaration(type) ? templateParamNames(type.node) : [];
}

/** Decorators that shape a class the emitter writes, so they have no effect on an `@extern_python` declaration. */
const DECLARATION_DECORATORS = ["python_enum", "python_dataclass", "python_error", "python_str"];

/**
 * Declare a project declaration marked `@extern_python`. Its class already exists, so it gets an entry
 * with no declarations: references to it import the module and use the class. Returns false when the
 * declaration is not marked.
 *
 * Its `@python_name` or `@python_enum` would name or shape a class the emitter does not write, so either
 * is an error. Template parameters are only names here: the external class carries its own signature.
 */
function declareIfExtern(ctx: CollectContext, type: Declared, node: DeclaredNode): boolean {
  const path = getExternPython(ctx.program, type);
  if (path === undefined) return false;
  checkDecorators(ctx, node, DECLARATION_DECORATORS);

  const parsed = parseExternPath(path);
  if ("reason" in parsed) {
    ctx.report("invalid-extern-python", type, { path, reason: parsed.reason });
    return true;
  }
  // `@python_name` is also read from state, so it is checked through its reader, and the rest from the syntax.
  const decorated = decoratorNames(node);
  const clashing =
    getPythonName(ctx.program, type) !== undefined
      ? "python_name"
      : DECLARATION_DECORATORS.find((name) => decorated.includes(name));
  if (clashing !== undefined) {
    ctx.report("invalid-extern-python", type, {
      path,
      reason: `@${clashing} has no effect on an extern declaration, whose name comes from the path`,
    });
    return true;
  }
  const entry = ctx.addEntry(node, parsed.module, parsed.name, templateParamNames(node), false);
  entry.extern = true;
  entry.decls = [];
  return true;
}

/**
 * Declare a project scalar, and queue its conversion. A scalar becomes a `typing.NewType` of the one it extends, or of
 * `object` with no `extends`. `typing.NewType` takes no type parameters, so a templated scalar is skipped unless it is
 * `@extern_python`.
 */
function declareScalar(ctx: CollectContext, scalar: Scalar, conversions: Conversion[]): void {
  const node = scalar.node;
  if (node === undefined || !ctx.isProject(scalar)) return;
  if (declareIfExtern(ctx, scalar, node)) return;
  if (templateParamNames(node).length > 0) {
    ctx.report("unsupported-declaration", scalar, { kind: "templated scalar" });
    return;
  }
  const module = ctx.moduleOf(scalar);
  if (module === undefined) return;
  const name = typeLevelName(ctx, scalar, scalar.name);
  if (name === undefined) return;
  // An `@encode` on a scalar is the encoding of each field, parameter and response body of its type.
  checkDecorators(ctx, node, importsHttp(ctx.program) ? ["encode"] : []);
  checkDeclarationDirectives(ctx, node);
  const entry = ctx.addEntry(node, module, name, [], !isInternal(node));
  entry.deprecated = deprecatedMessage(node);
  conversions.push((c) => {
    c.beginDeclaration(entry);
    entry.decls = convertScalar(c, entry, scalar);
  });
}

/**
 * The syntax nodes of the operations that an operation of a project interface is copied from with `is`. A top-level
 * `op` among them is a template for those methods, and it is not written as a declaration of its own.
 */
function copiedFrom(ctx: CollectContext, ns: Namespace, nodes: Set<unknown> = new Set()): Set<unknown> {
  for (const iface of ns.interfaces.values()) {
    if (!ctx.isProject(iface)) continue;
    for (const op of iface.operations.values()) {
      for (let source = op.sourceOperation; source !== undefined; source = source.sourceOperation)
        nodes.add(source.node);
    }
  }
  for (const child of ns.namespaces.values()) copiedFrom(ctx, child, nodes);
  return nodes;
}

/** Declare every project declaration in a namespace and its children, and queue its conversion. */
function declareNamespace(ctx: CollectContext, ns: Namespace, conversions: Conversion[], copied: Set<unknown>): void {
  for (const scalar of ns.scalars.values()) declareScalar(ctx, scalar, conversions);
  for (const op of ns.operations.values()) {
    if (ctx.isProject(op) && !copied.has(op.node)) ctx.report("unsupported-declaration", op, { kind: "operation" });
  }
  for (const type of [...ns.models.values(), ...ns.enums.values(), ...ns.unions.values(), ...ns.interfaces.values()]) {
    const node = type.node;
    if (node === undefined || !ctx.isProject(type)) continue;
    // An authentication scheme describes credentials, which a client takes through `auth_for`, so it has no class.
    if (type.kind === "Model" && isAuthScheme(ctx.program, type)) continue;
    if (declareIfExtern(ctx, type, node)) continue;
    const module = ctx.moduleOf(type);
    if (module === undefined) continue;
    const params = templateParams(type);
    const name = typeLevelName(ctx, type, type.name ?? "");
    if (name === undefined) continue;
    checkDecorators(ctx, node, declarationDecorators(ctx, type));
    checkDeclarationDirectives(ctx, node);
    const entry = ctx.addEntry(node, module, name, params, !isInternal(node));
    entry.deprecated = deprecatedMessage(node);
    conversions.push((c) => convert(c, entry, type));
  }

  for (const child of ns.namespaces.values()) {
    if (ctx.isProject(child)) declareNamespace(ctx, child, conversions, copied);
  }
}

/** Convert one declaration, recording what it refers to. A failed conversion leaves `decls` unset. */
function convert(ctx: CollectContext, entry: Entry, type: Model | Enum | Union | Interface): void {
  ctx.beginDeclaration(entry);
  const typeParams = convertTypeParams(ctx, entry.node);
  if (typeParams === undefined) return;
  entry.typeParams = typeParams;
  switch (type.kind) {
    case "Model":
      entry.decls = convertModel(ctx, entry, type);
      break;
    case "Enum":
      entry.decls = convertEnum(ctx, entry, type);
      break;
    case "Union":
      entry.decls = convertUnion(ctx, entry, type);
      break;
    case "Interface":
      entry.decls = convertInterface(ctx, entry, type);
      break;
  }
}

/**
 * Collect every project declaration into Python declarations, with the dependencies between them.
 * Checks and rendering happen afterwards, on `ctx.entries`.
 */
export function collectProgram(program: Program, options: PythonEmitterOptions, sink?: DiagnosticSink): CollectContext {
  const ctx = new CollectContext(program, options, sink);
  const conversions: Conversion[] = [];
  checkPythonNameTargets(ctx);
  for (const declaration of httpRuntimeDeclarations(program)) {
    if (declaration.node !== undefined) declareIfExtern(ctx, declaration, declaration.node);
  }
  declareNamespace(
    ctx,
    program.getGlobalNamespaceType(),
    conversions,
    copiedFrom(ctx, program.getGlobalNamespaceType()),
  );

  const aliases = findAliasSites(ctx)
    .map((site) => ({ site, entry: declareAlias(ctx, site) }))
    .filter((a): a is { site: AliasSite; entry: Entry } => a.entry !== undefined);
  for (const { site, entry } of aliases) {
    conversions.push((c) => {
      c.beginDeclaration(entry);
      entry.decls = convertAlias(c, entry, site.node);
    });
  }

  for (const run of conversions) run(ctx);
  finishClients(ctx);
  return ctx;
}
