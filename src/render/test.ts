import type { PyClient, PyClientMethod, PyDefault, PyExample, PyModule } from "../ir.js";
import { IMPORTED_STDLIB_MODULES, testModuleName } from "../names.js";
import { conNodes, defaultNodes, defaultTypes, hasExamples } from "../walk.js";
import { defLines, docstring, SELF } from "./decl.js";
import { defaultDoc } from "./default.js";
import { assignmentLines, atom, group, layoutLines, plain, type Item } from "./layout.js";
import { pyString } from "./string.js";
import type { RenderContext } from "./type.js";

/** The names a test binds. */
interface Locals {
  requests: string;
  request: string;
  answer: string;
  client: string;
  result: string;
}

/**
 * The names a test binds, given the top package of every module the test module imports. A name that is one of those
 * packages would shadow it inside the test, so it takes a trailing underscore: with `import client`, the client is
 * `client_`.
 */
function localsFor(roots: ReadonlySet<string>): Locals {
  const free = (name: string): string => (roots.has(name) ? free(`${name}_`) : name);
  return {
    requests: free("requests"),
    request: free("request"),
    answer: free("answer"),
    client: free("client"),
    result: free("result"),
  };
}

/** The values a client's examples write: every argument, response body and result. */
function valuesOf(client: PyClient): PyDefault[] {
  return client.methods.flatMap((method) =>
    (method.examples ?? []).flatMap((example) => [
      ...example.args.map((arg) => arg.value),
      ...(example.response === undefined ? [] : [example.response.body, example.response.result]),
    ]),
  );
}

/** Whether a client's tests need credentials: an operation with an example uses `@useAuth`. */
function needsAuth(client: PyClient): boolean {
  return client.methods.some((method) => method.examples !== undefined && method.auth !== undefined);
}

/**
 * A pattern that the path of a request to a route matches at its end, with `.+` for each `{placeholder}`:
 * `/v2/positions/{id}` is `/v2/positions/.+$`. It is matched at the end because the `@server` URL may have a path of
 * its own, which comes first.
 */
function pathPattern(path: string): string {
  const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return `${path
    .split(/\{[^}]*\}/)
    .map(literal)
    .join(".+")}$`;
}

/**
 * The test of one example. A transport records the request and answers with the example's return value as JSON, or
 * with no body when the example has none. The method is called with the example's arguments, each by keyword. Then
 * the request's verb and path are checked, and what the method returned is compared with the example's return value.
 */
function testLines(
  method: PyClientMethod,
  example: PyExample,
  index: number,
  client: string,
  names: Locals,
  ctx: RenderContext,
): string[] {
  const indent = "        ";
  const response = example.response;
  const answer: Item[] = [plain(atom("200"))];
  if (response !== undefined) answer.push({ label: "json=", value: defaultDoc(response.body, ctx) });
  const transport = group("httpx.MockTransport(", ")", [plain(atom(names.answer))]);
  const call = group(
    `await ${names.client}.${method.name}(`,
    ")",
    example.args.map((arg) => ({ label: `${arg.name}=`, value: defaultDoc(arg.value, ctx) })),
  );
  const sent = `${names.requests}[0]`;
  const check = (assertion: string, items: string[]): string[] =>
    layoutLines(
      indent,
      "",
      group(
        `self.${assertion}(`,
        ")",
        items.map((item) => plain(atom(item))),
      ),
      "",
    );
  return [
    ...defLines("    ", `async def test_${method.name}_${index}`, [SELF], "None"),
    ...(example.doc === undefined ? [] : docstring(example.doc, indent)),
    `${indent}${names.requests}: list[httpx.Request] = []`,
    "",
    `${indent}def ${names.answer}(${names.request}: httpx.Request) -> httpx.Response:`,
    `${indent}    ${names.requests}.append(${names.request})`,
    ...layoutLines(`${indent}    `, "return ", group("httpx.Response(", ")", answer), ""),
    "",
    ...assignmentLines(
      indent,
      `${names.client} = `,
      group(`${client}(`, ")", [{ label: "transport=", value: transport }]),
    ),
    `${indent}async with ${names.client}:`,
    ...(response === undefined
      ? layoutLines(`${indent}    `, "", call, "")
      : assignmentLines(`${indent}    `, `${names.result} = `, call)),
    "",
    ...check("assertEqual", [`${sent}.method`, pyString(method.verb)]),
    ...check("assertRegex", [`${sent}.url.path`, pyString(pathPattern(method.path))]),
    ...(response === undefined
      ? []
      : layoutLines(
          indent,
          "",
          group("self.assertEqual(", ")", [plain(atom(names.result)), plain(defaultDoc(response.result, ctx))]),
          "",
        )),
  ];
}

/**
 * The test class of a client: one test per example of each method, numbered from 1 within the method. A client with an
 * operation that uses `@useAuth` is tested through a nested subclass with empty credentials, since the generated class
 * has none.
 */
function testClassLines(module: string, client: PyClient, names: Locals, ctx: RenderContext): string[] {
  const generated = `${module}.${client.name}`;
  const auth = needsAuth(client);
  const blocks: string[][] = [];
  if (auth) {
    blocks.push([
      `    class Client(${generated}):`,
      `        """The client with empty credentials, which send a request as it is."""`,
      "",
      "        @typing.override",
      ...defLines("        ", "def auth_for", [SELF, "scheme: str"], "httpx.Auth"),
      "            return httpx.Auth()",
    ]);
  }
  for (const method of client.methods) {
    for (const [i, example] of (method.examples ?? []).entries()) {
      blocks.push(testLines(method, example, i + 1, auth ? "self.Client" : generated, names, ctx));
    }
  }
  return [
    `class Test${client.name}(unittest.IsolatedAsyncioTestCase):`,
    ...blocks.flatMap((block, i) => (i === 0 ? block : ["", ...block])),
  ];
}

/**
 * Print the test module of a module: a `unittest` test case for each client with an `@opExample`, with one test per
 * example. `undefined` when the module has no such client, so no file is written. The tests need only `unittest` and
 * `httpx`, and are laid out as `ruff format` would.
 */
export function renderTestModule(mod: PyModule): string | undefined {
  const clients = mod.decls.filter(hasExamples);
  if (clients.length === 0) return undefined;
  const ctx = { module: testModuleName(mod.name) };
  const values = clients.flatMap(valuesOf);

  // A value names its types through their modules, and a `decimal.Decimal` names `decimal`. Every test names `typing`,
  // for its `self`.
  const named = new Set([mod.name]);
  for (const type of values.flatMap(defaultTypes)) {
    for (const con of conNodes(type)) {
      if (con.module !== undefined) named.add(con.module);
    }
  }
  const stdlib = new Set(["typing", "unittest", ...[...named].filter((module) => IMPORTED_STDLIB_MODULES.has(module))]);
  if (values.some((value) => defaultNodes(value).some((node) => node.kind === "decimal"))) stdlib.add("decimal");
  const project = [...named].filter((module) => !IMPORTED_STDLIB_MODULES.has(module)).sort();

  const names = localsFor(new Set([...stdlib, "httpx", ...project].map((module) => module.split(".")[0])));
  // Three blocks, as an import sorter orders them: the standard library, then `httpx`, then the project's modules.
  const imports = [
    "from __future__ import annotations",
    "",
    ...[...stdlib].sort().map((module) => `import ${module}`),
    "",
    "import httpx",
    "",
    ...project.map((module) => `import ${module}`),
  ];
  const sections = [imports.join("\n"), ...clients.map((c) => testClassLines(mod.name, c, names, ctx).join("\n"))];
  return sections.join("\n\n\n") + "\n";
}
