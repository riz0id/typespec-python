import {
  isErrorModel,
  listServices,
  type Interface,
  type Model,
  type ModelProperty,
  type Operation,
  type Program,
  type Type,
} from "@typespec/compiler";
import { getHttpService, getServers, type HttpOperation, type HttpService } from "@typespec/http";
import type { PyClient, PyClientMethod, PyDecl, PyType, PyWireLocation } from "../ir.js";
import { docWithNotes } from "./ast.js";
import { checkMember } from "./checks.js";
import { isEmitted, type CollectContext, type Entry } from "./context.js";
import { docOf, operationDocOf, type ArgDoc } from "./docs.js";
import { convertParams, OPERATION_DECORATORS } from "./interface.js";
import { valueLevelName } from "./naming.js";
import { declaredType, toPyType, unionOf } from "./type-expr.js";

/** The HTTP operations of an interface, and the service they belong to. */
export interface HttpInterface {
  service: HttpService;
  operations: HttpOperation[];
}

/** The HTTP interfaces of each program, found once. */
const httpInterfaces = new WeakMap<Program, Map<Interface, HttpInterface>>();

/** Whether the program imports `@typespec/http`, whose decorators live in `TypeSpec.Http`. */
function importsHttp(program: Program): boolean {
  return program.getGlobalNamespaceType().namespaces.get("TypeSpec")?.namespaces.get("Http") !== undefined;
}

/**
 * The interfaces of every `@service` namespace, with their HTTP operations. A program that does not import
 * `@typespec/http` has none, so its interfaces stay protocols. The library validates the routes itself, so the
 * diagnostics of the resolution are not reported again here.
 */
function interfacesOf(program: Program): Map<Interface, HttpInterface> {
  let found = httpInterfaces.get(program);
  if (found !== undefined) return found;
  found = new Map();
  if (importsHttp(program)) {
    for (const { type } of listServices(program)) {
      const [service] = getHttpService(program, type);
      for (const op of service.operations) {
        if (op.container.kind !== "Interface") continue;
        const entry = found.get(op.container) ?? { service, operations: [] };
        entry.operations.push(op);
        found.set(op.container, entry);
      }
    }
  }
  httpInterfaces.set(program, found);
  return found;
}

/** The HTTP operations of an interface of a `@service` namespace, or `undefined` when it is not one. */
export function httpOperationsOf(ctx: CollectContext, iface: Interface): HttpInterface | undefined {
  return interfacesOf(ctx.program).get(iface);
}

/**
 * The library's `Python.Http` declarations, which are `@extern_python`, when the program has a client. They are not
 * project declarations, so they are declared on their own, before any client refers to them. A program without a client
 * does not import the runtime, so its modules are not checked against the runtime's.
 */
export function httpRuntimeDeclarations(program: Program): Model[] {
  if (interfacesOf(program).size === 0) return [];
  const ns = program.getGlobalNamespaceType().namespaces.get("Python")?.namespaces.get("Http");
  return ns === undefined ? [] : [...ns.models.values()];
}

/** The model of `Python.Http.AsyncServiceClient`, the base of every client. */
function runtimeBase(program: Program): Model | undefined {
  return httpRuntimeDeclarations(program).find((m) => m.name === "AsyncServiceClient");
}

/** The `@typespec/http` decorators an HTTP client reads on its interface. */
export const HTTP_INTERFACE_DECORATORS: readonly string[] = ["route"];

/** The `@typespec/http` decorators an HTTP client reads on an operation: its route and its verb. */
const HTTP_OPERATION_DECORATORS: readonly string[] = [
  ...OPERATION_DECORATORS,
  "route",
  "sharedRoute",
  "get",
  "put",
  "post",
  "patch",
  "delete",
  "head",
];

/** The `@typespec/http` decorators an HTTP client reads on a parameter: where it goes in the request. */
const HTTP_PARAMETER_DECORATORS: readonly string[] = ["query", "path", "header", "cookie", "body", "bodyRoot"];

/** The names a client inherits from `AsyncServiceClient`, which a method must not replace. */
const INHERITED_NAMES = [
  "http_client",
  "timeout",
  "service_for",
  "decode_error",
  "decode_error_as",
  "call",
  "call_any",
  "aclose",
];

/** `MarketData` becomes `market_data`. */
function snakeCase(name: string): string {
  return name
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase();
}

/**
 * The name of a client's URL field: its class name without an `Async` prefix and a `Client`, `Api` or `Service`
 * suffix, in snake case, then `_url`. `AsyncDataClient` and `DataApi` both give `data_url`.
 */
export function urlFieldName(className: string): string {
  const stem = className.replace(/^Async(?=[A-Z])/, "").replace(/(Client|Api|API|Service)$/, "");
  return `${stem === "" ? "base" : snakeCase(stem)}_url`;
}

/** One parameter's place in the request, as `typespec_python.http.Location` names it, and its wire name. */
interface Placement {
  location: PyWireLocation;
  wireName: string;
}

/**
 * Where a parameter goes: a path, query or header parameter by its HTTP name, the explicit `@body` or `@bodyRoot`, or
 * otherwise a property of the implicit JSON body. `undefined` after a `@cookie` parameter was reported.
 */
function placementOf(ctx: CollectContext, http: HttpOperation, source: ModelProperty): Placement | undefined {
  const param = http.parameters.parameters.find((p) => p.param === source || p.param.name === source.name);
  if (param !== undefined) {
    switch (param.type) {
      case "query":
        return { location: param.explode ? "query*" : "query", wireName: param.name };
      case "path":
        return { location: "path", wireName: param.name };
      case "header":
        return { location: "header", wireName: param.name };
      case "cookie":
        ctx.report("unsupported-feature", source, { feature: "A @cookie parameter" });
        return undefined;
    }
  }
  const body = http.parameters.body;
  if (body?.property !== undefined && (body.property === source || body.property.name === source.name)) {
    return { location: "body", wireName: source.name };
  }
  return { location: "field", wireName: source.name };
}

/** Whether a parameter takes the default placement of `call`, so it needs no entry in `wire`. */
function isDefaultPlacement(name: string, path: string, placement: Placement): boolean {
  if (placement.wireName !== name) return false;
  const inPath = path.includes(`{${name}}`);
  return placement.location === (inPath ? "path" : "query");
}

/**
 * The success and error types of an operation's responses. A response whose type is an `@error` model is an error.
 * The others are its success bodies: one type, a union of several, or `None` for a response with no body.
 */
function responsesOf(ctx: CollectContext, http: HttpOperation): { returns?: PyType; errors: Type[] } {
  const errors: Type[] = [];
  const success: PyType[] = [];
  let failed = false;
  for (const response of http.responses) {
    if (isErrorModel(ctx.program, response.type)) {
      errors.push(response.type);
      continue;
    }
    const contents = response.responses.length === 0 ? [{ body: undefined }] : response.responses;
    for (const content of contents) {
      const body = content.body;
      if (body === undefined) {
        success.push({ kind: "none" });
        continue;
      }
      if (body.bodyKind !== "single") {
        ctx.report("unsupported-feature", http.operation, { feature: `A ${body.bodyKind} response body` });
        failed = true;
        continue;
      }
      const converted = toPyType(ctx, body.type);
      if (converted === undefined) failed = true;
      else success.push(converted);
    }
  }
  if (failed) return { errors };
  return { returns: success.length === 0 ? { kind: "none" } : unionOf(success), errors };
}

/** The operation whose doc a method takes: the first of it and the operations it is copied from that has one. */
function docSource(ctx: CollectContext, op: Operation): Operation {
  for (let current: Operation | undefined = op; current !== undefined; current = current.sourceOperation) {
    if (operationDocOf(ctx, current, current.node) !== undefined) return current;
  }
  return op;
}

/** One method of a client, or `undefined` when the operation cannot be converted. */
function convertClientMethod(
  ctx: CollectContext,
  http: HttpOperation,
  reserved: ReadonlySet<string>,
  errors: Type[],
): PyClientMethod | undefined {
  const op = http.operation;
  checkMember(ctx, op.node, HTTP_OPERATION_DECORATORS);
  const name = valueLevelName(ctx, op, op.name);
  if (name === undefined) return undefined;
  if (reserved.has(name)) {
    ctx.report("invalid-python-name", op, { name, level: "value-level" });
    return undefined;
  }

  // A multipart or file body is not JSON, so its parameters have no placement, and they are not converted.
  const body = http.parameters.body;
  if (body !== undefined && body.bodyKind !== "single") {
    ctx.report("unsupported-feature", op, { feature: `A ${body.bodyKind} request body` });
    return undefined;
  }
  const { params, notes, sources, failed } = convertParams(ctx, op, HTTP_PARAMETER_DECORATORS);
  const wire: NonNullable<PyClientMethod["wire"]> = [];
  let placed = !failed;
  const args: ArgDoc[] = [];
  params.forEach((param, i) => {
    const source = sources[i];
    const placement = placementOf(ctx, http, source);
    if (placement === undefined) {
      placed = false;
      return;
    }
    wire.push({ name: param.name, ...placement });
    const doc = docOf(ctx, source, source.node);
    if (doc !== undefined) args.push({ name: param.name, doc });
  });

  ctx.beginMember();
  const { returns, errors: opErrors } = responsesOf(ctx, http);
  errors.push(...opErrors);
  notes.push(...[...new Set(ctx.pendingNotes)].map((note) => `returns: ${note}`));
  if (!placed || returns === undefined) return undefined;

  const path = http.path;
  const overrides = wire.filter((w) => !isDefaultPlacement(w.name, path, w));
  const source = docSource(ctx, op);
  const route = `\`\`${http.verb.toUpperCase()} ${path}\`\``;
  return {
    name,
    params,
    returns,
    verb: http.verb.toUpperCase(),
    path,
    wire: overrides.length === 0 ? undefined : overrides,
    // Decided once every declaration is converted, by `finishClients`.
    classReturn: false,
    doc: docWithNotes(operationDocOf(ctx, source, source.node, { route, args }), notes),
  };
}

/**
 * Convert an interface of a `@typespec/http` service to a client: a subclass of `AsyncServiceClient` whose URL field
 * holds the service's `@server` URL, with one method per operation. Each method sends its request through `call`. An
 * operation inherited with `extends` is a method of the client like its own, since the base class is the runtime's.
 */
export function convertClient(
  ctx: CollectContext,
  entry: Entry,
  iface: Interface,
  http: HttpInterface,
): PyDecl[] | undefined {
  const baseModel = runtimeBase(ctx.program);
  const base = baseModel === undefined ? undefined : declaredType(ctx, baseModel);
  if (base === undefined) return undefined;

  let failed = false;
  const servers = getServers(ctx.program, http.service.namespace);
  const server = servers?.[0];
  if (server === undefined) {
    ctx.report("http-no-server", iface, { service: http.service.namespace.name, name: entry.name });
    failed = true;
  } else if (server.parameters.size > 0) {
    ctx.report("unsupported-feature", iface, { feature: "A @server URL with parameters" });
    failed = true;
  }

  const urlField = urlFieldName(entry.name);
  const reserved = new Set([...INHERITED_NAMES, urlField]);
  const methods: PyClientMethod[] = [];
  const seen = new Set<string>();
  const errors: Type[] = [];
  for (const op of http.operations) {
    const method = convertClientMethod(ctx, op, reserved, errors);
    if (method === undefined) {
      failed = true;
      continue;
    }
    if (seen.has(method.name)) {
      ctx.report("name-clash", op.operation, { level: "value-level", name: method.name, module: entry.module });
      failed = true;
      continue;
    }
    seen.add(method.name);
    methods.push(method);
  }

  const distinct = [...new Set(errors)];
  if (distinct.length > 1) {
    const models = distinct.map((t) => ("name" in t && typeof t.name === "string" ? t.name : t.kind)).join(", ");
    ctx.report("http-error-models", iface, { name: entry.name, models });
    failed = true;
  }
  const errorType = distinct.length === 1 ? toPyType(ctx, distinct[0]) : undefined;
  if (distinct.length === 1 && errorType === undefined) failed = true;
  if (failed || server === undefined) return undefined;

  const client: PyClient = {
    kind: "client",
    name: entry.name,
    base,
    urlField,
    url: server.url.replace(/\/+$/, ""),
    urlDoc: server.description === undefined ? undefined : server.description.split("\n"),
    errorType,
    methods,
    doc: docWithNotes(docOf(ctx, iface, iface.node), [], entry.deprecated),
    exported: entry.exported,
  };
  return [client];
}

/**
 * Whether a type is a class that `call` can take as `type[T]`: a builtin, a collection, `None`, `typing.Any`, or a
 * declaration whose Python form is a class. A union, a `Literal`, a type variable, a `type` alias and a new type are
 * not, and neither is `typing.Never`. An `@extern_python` declaration is taken to be a class.
 */
function isClassType(byName: ReadonlyMap<string, PyDecl["kind"]>, type: PyType): boolean {
  switch (type.kind) {
    case "list":
    case "dict":
    case "tuple":
    case "none":
      return true;
    case "con": {
      if (type.module === "typing") return type.name === "Any";
      const kind = byName.get(`${type.module ?? ""}:${type.name}`);
      return kind === undefined || kind === "dataclass" || kind === "enum" || kind === "client";
    }
    default:
      return false;
  }
}

/**
 * Decide, for every client method, whether its return type is a class. A reference names a declaration of another
 * entry, which is only known once every declaration is converted, so this runs after the conversions.
 */
export function finishClients(ctx: CollectContext): void {
  const byName = new Map<string, PyDecl["kind"]>();
  for (const entry of ctx.entries) {
    if (!isEmitted(entry)) continue;
    for (const decl of entry.decls) byName.set(`${entry.module}:${decl.name}`, decl.kind);
  }
  for (const entry of ctx.entries) {
    if (!isEmitted(entry)) continue;
    for (const decl of entry.decls) {
      if (decl.kind !== "client") continue;
      for (const method of decl.methods) method.classReturn = isClassType(byName, method.returns);
    }
  }
}
