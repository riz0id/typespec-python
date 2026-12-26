import {
  isErrorModel,
  listServices,
  type Enum,
  type Interface,
  type Model,
  type ModelProperty,
  type Operation,
  type Program,
  type Type,
} from "@typespec/compiler";
import {
  getAuthenticationForOperation,
  getHttpService,
  getServers,
  type HttpOperation,
  type HttpService,
} from "@typespec/http";
import { getPythonName } from "../decorators.js";
import inheritedNames from "./inherited-names.json" with { type: "json" };
import type { PyClient, PyClientMethod, PyDecl, PyEncoding, PyLocation, PyType } from "../ir.js";
import { docWithNotes } from "./ast.js";
import { checkMember } from "./checks.js";
import { isEmitted, type CollectContext, type Entry } from "./context.js";
import { docOf, operationDocOf, type ArgDoc } from "./docs.js";
import { convertParams, OPERATION_DECORATORS } from "./interface.js";
import { valueLevelName } from "./naming.js";
import { declaredType, toPyType, unionOf } from "./type-expr.js";
import { encodingOf, importsHttp, namespaceAt } from "./wire.js";

/** The HTTP operations of an interface, and the service they belong to. */
export interface HttpInterface {
  service: HttpService;
  operations: HttpOperation[];
}

/** The HTTP interfaces of each program, found once. */
const httpInterfaces = new WeakMap<Program, Map<Interface, HttpInterface>>();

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
export function httpRuntimeDeclarations(program: Program): (Model | Enum)[] {
  if (interfacesOf(program).size === 0) return [];
  const ns = namespaceAt(program, "Python", "Http");
  return ns === undefined ? [] : [...ns.models.values(), ...ns.enums.values()];
}

/**
 * The authentication models of `@typespec/http`, which a project model copies with `is` to declare a scheme. These are
 * the members of its `HttpAuth` union, in `@typespec/http`'s `dist/src/types.d.ts` (1.x). The library has no runtime
 * list of them, so a model added to that union must be added here.
 */
const AUTH_MODELS: ReadonlySet<string> = new Set([
  "BasicAuth",
  "BearerAuth",
  "ApiKeyAuth",
  "OAuth2Auth",
  "OpenIdConnectAuth",
  "NoAuth",
]);

/**
 * Whether a model declares an authentication scheme, such as `model SignatureAuth is ApiKeyAuth<...>`: it is, or is
 * copied with `is` from, a `@typespec/http` authentication model. A scheme describes credentials, which a client takes
 * through `auth_for`, not data, so it has no class.
 */
export function isAuthScheme(program: Program, model: Model): boolean {
  const http = namespaceAt(program, "TypeSpec", "Http");
  if (http === undefined) return false;
  for (let current: Model | undefined = model; current !== undefined; current = current.sourceModel) {
    if (current.namespace === http && AUTH_MODELS.has(current.name)) return true;
  }
  return false;
}

/** The model of a `Python.Http` declaration, such as `AsyncServiceClient`, the base of every client. */
function runtimeDeclaration(program: Program, name: string): Model | Enum | undefined {
  const ns = namespaceAt(program, "Python", "Http");
  return ns?.models.get(name) ?? ns?.enums.get(name);
}

/** The `@typespec/http` decorators an HTTP client reads on its interface: its route prefix and its auth. */
export const HTTP_INTERFACE_DECORATORS: readonly string[] = ["route", "useAuth"];

/** The `@typespec/http` decorators an HTTP client reads on an operation: its route, its verb and its auth. */
const HTTP_OPERATION_DECORATORS: readonly string[] = [
  ...OPERATION_DECORATORS,
  "useAuth",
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
const HTTP_PARAMETER_DECORATORS: readonly string[] = [
  "query",
  "path",
  "header",
  "cookie",
  "body",
  "bodyRoot",
  "encode",
];

/**
 * The id of the one `@useAuth` scheme of an operation, `null` when it needs none, or `undefined` after its auth was
 * reported. The operation's own `@useAuth` comes first, then its interface's, then its namespace's. Only one scheme is
 * supported: alternatives such as `BearerAuth | NoAuth`, and schemes used together, are `unsupported-feature`.
 */
function authOf(ctx: CollectContext, op: Operation): string | null | undefined {
  const auth = getAuthenticationForOperation(ctx.program, op);
  if (auth === undefined) return null;
  const options = auth.options.filter((option) => option.schemes.some((scheme) => scheme.type !== "noAuth"));
  if (options.length === 0) return null;
  const [scheme, ...rest] = options[0].schemes;
  if (options.length > 1 || options.length < auth.options.length || rest.length > 0 || scheme === undefined) {
    ctx.report("unsupported-feature", op, {
      feature: "An operation with more than one @useAuth scheme, or with an optional one",
    });
    return undefined;
  }
  return scheme.id;
}

/** `MarketData` becomes `market_data`. */
function snakeCase(name: string): string {
  return name
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase();
}

/**
 * The name of a client's URL field: its class name without an `Async` prefix and a `Client`, `Api` or `Service`
 * suffix, in snake case, then `_url`. `AsyncDataClient` and `DataApi` both give `data_url`. A name with no stem left
 * gives `service_url`, since `base_url` is a property of `httpx.AsyncClient`.
 */
export function urlFieldName(className: string): string {
  const stem = className.replace(/^Async(?=[A-Z])/, "").replace(/(Client|Api|API|Service)$/, "");
  return `${stem === "" ? "service" : snakeCase(stem)}_url`;
}

/** One parameter's place in the request, a member of `typespec_python.http.Location`, and its wire name. */
interface Placement {
  location: PyLocation;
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
        return { location: param.explode ? "QUERY_EXPLODE" : "QUERY", wireName: param.name };
      case "path":
        return { location: "PATH", wireName: param.name };
      case "header":
        return { location: "HEADER", wireName: param.name };
      case "cookie":
        ctx.report("unsupported-feature", source, { feature: "A @cookie parameter" });
        return undefined;
    }
  }
  const body = http.parameters.body;
  if (body?.property !== undefined && (body.property === source || body.property.name === source.name)) {
    return { location: "BODY", wireName: source.name };
  }
  return { location: "FIELD", wireName: source.name };
}

/** Whether a parameter takes the default placement of `call` and no encoding, so it needs no entry in `wire`. */
function isDefaultPlacement(name: string, path: string, placement: Placement & { encoding?: PyEncoding }): boolean {
  if (placement.wireName !== name || placement.encoding !== undefined) return false;
  const inPath = path.includes(`{${name}}`);
  return placement.location === (inPath ? "PATH" : "QUERY");
}

/**
 * The success and error types of an operation's responses. A response whose type is an `@error` model is an error.
 * The others are its success bodies: one type, a union of several, or `None` for a response with no body.
 */
function responsesOf(
  ctx: CollectContext,
  http: HttpOperation,
): { returns?: PyType; encoding?: PyEncoding; errors: Type[] } {
  const errors: Type[] = [];
  const success: PyType[] = [];
  // The encoding of each success body, which `call` takes once for the response.
  const encodings = new Set<PyEncoding | null>();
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
      const encoding = encodingOf(ctx, body.type, http.operation);
      if (converted === undefined || encoding === undefined) failed = true;
      else {
        success.push(converted);
        encodings.add(encoding);
      }
    }
  }
  if (encodings.size > 1) {
    ctx.report("unsupported-feature", http.operation, { feature: "Response bodies with different encodings" });
    failed = true;
  }
  if (failed) return { errors };
  const [encoding] = encodings;
  return {
    returns: success.length === 0 ? { kind: "none" } : unionOf(success),
    ...(encoding == null ? {} : { encoding }),
    errors,
  };
}

/** The Python name of an operation's one `@error` model, for its docstring, or `undefined` unless it has exactly one. */
function errorName(ctx: CollectContext, errors: readonly Type[]): string | undefined {
  const distinct = [...new Set(errors)];
  const [error] = distinct;
  if (distinct.length !== 1 || error.kind !== "Model") return undefined;
  return getPythonName(ctx.program, error) ?? error.name;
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
    const encoding = encodingOf(ctx, source.type, source, source);
    if (placement === undefined || encoding === undefined) {
      placed = false;
      return;
    }
    wire.push({ name: param.name, ...placement, ...(encoding === null ? {} : { encoding }) });
    const doc = docOf(ctx, source, source.node);
    if (doc !== undefined) args.push({ name: param.name, doc });
  });

  ctx.beginMember();
  const { returns, encoding, errors: opErrors } = responsesOf(ctx, http);
  notes.push(...[...new Set(ctx.pendingNotes)].map((note) => `returns: ${note}`));
  const auth = authOf(ctx, op);
  if (!placed || returns === undefined || auth === undefined) return undefined;
  // Only a method that is kept counts toward the client's one `@error` model.
  errors.push(...opErrors);

  const verb = http.verb.toUpperCase();
  const path = http.path;
  const overrides = wire.filter((w) => !isDefaultPlacement(w.name, path, w));
  const source = docSource(ctx, op);
  const route = `\`\`${verb} ${path}\`\``;
  return {
    name,
    params,
    returns,
    verb,
    path,
    wire: overrides.length === 0 ? undefined : overrides,
    // Decided once every declaration is converted, by `finishClients`.
    classReturn: false,
    ...(auth === null ? {} : { auth }),
    ...(encoding === undefined ? {} : { encoding }),
    doc: docWithNotes(
      operationDocOf(ctx, source, source.node, { route, args, raises: errorName(ctx, opErrors) }),
      notes,
    ),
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
  const baseModel = runtimeDeclaration(ctx.program, "AsyncServiceClient");
  const base = baseModel === undefined ? undefined : declaredType(ctx, baseModel);
  const verbsModel = runtimeDeclaration(ctx.program, "Verbs");
  const verbs = verbsModel === undefined ? undefined : declaredType(ctx, verbsModel);
  const locationModel = runtimeDeclaration(ctx.program, "Location");
  const location = locationModel === undefined ? undefined : declaredType(ctx, locationModel);
  if (base === undefined || verbs === undefined || location === undefined) {
    // The compiler does not import the emitter's library on its own, so a project that never imports it has no
    // `Python.Http` declarations.
    ctx.report("http-no-runtime", iface, { name: entry.name });
    return undefined;
  }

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
  // The names a method must not replace, from `inherited-names.json`, which the runtime's test checks.
  const reserved = new Set([...inheritedNames, urlField]);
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
    verbs,
    location,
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
