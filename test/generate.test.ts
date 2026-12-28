import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import * as api from "../src/index.js";
import { generatePython, getExternPython, getFlatten, getPythonName, outputFiles, renderModule } from "../src/index.js";
import { diagnosticCodes, emitPython, fixturesRoot, pythonTester, sharedRoot } from "./tester.js";

/** Every file under `dir`, as paths relative to it with forward slashes. Bytecode caches are left out. */
function filesUnder(dir: string, base = dir): string[] {
  return readdirSync(dir)
    .filter((name) => name !== "__pycache__")
    .flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? filesUnder(path, base) : [relative(base, path).split("\\").join("/")];
    });
}

const fixtures = readdirSync(fixturesRoot).filter((name) => statSync(join(fixturesRoot, name)).isDirectory());

function fileExists(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

const shared = Object.fromEntries(
  filesUnder(sharedRoot).map((file) => [`shared/${file}`, readFileSync(join(sharedRoot, file), "utf8")]),
);

describe("generatePython and outputFiles", () => {
  for (const name of fixtures) {
    it(`produces the golden files for ${name}, without writing any`, async () => {
      const dir = join(fixturesRoot, name);
      const sources: Record<string, string> = { ...shared };
      for (const file of filesUnder(dir)) {
        // As in the golden runner: `external/` is hand-written Python, and `expected/` is the answer.
        if (
          file.startsWith("expected/") ||
          file.startsWith("external/") ||
          file === "diagnostics.json" ||
          file === "options.json"
        ) {
          continue;
        }
        sources[file] = readFileSync(join(dir, file), "utf8");
      }

      const options = fileExists(join(dir, "options.json"))
        ? JSON.parse(readFileSync(join(dir, "options.json"), "utf8"))
        : {};
      const [result, diagnostics] = await emitPython(options).compileAndDiagnose(sources);
      const output = generatePython(result.program, options);
      if (diagnostics.some((d) => d.severity === "error")) {
        assert.equal(output, undefined, "an error must give no output");
        return;
      }
      assert.ok(output !== undefined, "generatePython reported an error that the emitter did not");

      const produced = Object.fromEntries(outputFiles(output).map((f) => [f.path, f.content]));
      const expectedDir = join(dir, "expected");
      const expected = Object.fromEntries(
        filesUnder(expectedDir).map((f) => [f, readFileSync(join(expectedDir, f), "utf8")]),
      );
      assert.deepEqual(Object.keys(produced).sort(), Object.keys(expected).sort(), "output files");
      for (const [file, content] of Object.entries(expected)) {
        assert.equal(produced[file], content, `contents of ${file}`);
      }
    });
  }

  it("a diagnostic sink receives the codes the default reporting gives, and an error gives no output", async () => {
    const [result, diagnostics] = await emitPython().compileAndDiagnose({
      "main.tsp": `namespace Pets;
model Dog {
  @python_name("n") a: string;
  @python_name("n") b: string;
  @minLength(1) c: string;
  d: numeric;
}`,
    });
    const received: string[] = [];
    const output = generatePython(result.program, {}, (diagnostic) => {
      received.push(diagnostic.code);
    });
    assert.equal(output, undefined);
    assert.deepEqual(received.sort(), diagnosticCodes(diagnostics));
  });

  it("a python_name on a namespace is reported through the sink, not when the program is checked", async () => {
    const code = 'namespace Pets; @python_name("Inner") namespace Dogs {}';
    // Checking alone runs the decorator, which must not report: no emitter, and so no sink, is involved yet.
    const [, checkOnly] = await pythonTester.compileAndDiagnose({ "main.tsp": code });
    assert.deepEqual(diagnosticCodes(checkOnly), []);

    const [result] = await emitPython().compileAndDiagnose({ "main.tsp": code });
    const received: string[] = [];
    generatePython(result.program, {}, (diagnostic) => {
      received.push(diagnostic.code);
    });
    assert.deepEqual(received.sort(), ["unsupported-decorator"]);
  });

  it("the dataclass-mutability option sets the default of a plain model", async () => {
    const code = "namespace Pets; model Dog { name: string; }";
    const [result] = await emitPython({ "dataclass-mutability": "mutable" }).compileAndDiagnose({ "main.tsp": code });
    const output = generatePython(result.program, { "dataclass-mutability": "mutable" });
    assert.ok(output !== undefined);
    const text = renderModule(output.modules.find((m) => m.name === "pets")!);
    assert.ok(text.includes("@dataclasses.dataclass(frozen=False, kw_only=True)"), text);
  });

  it("a model copied with `is` does not take the @python_error order of its source", async () => {
    const code = `namespace Pets;
@python_dataclass(Python.Mutability.Mutable) model Plain { name: string; }
@python_error(Python.InheritOrder.After) @error model A extends Plain { code: string; }
@error model B is A;`;
    const [result] = await emitPython().compileAndDiagnose({ "main.tsp": code });
    const output = generatePython(result.program);
    assert.ok(output !== undefined);
    const text = renderModule(output.modules.find((m) => m.name === "pets")!);
    assert.ok(text.includes("class B(builtins.Exception, Plain):"), text);
  });

  it("a module it returns can take a declaration of its own, which renders", async () => {
    const [result] = await emitPython().compileAndDiagnose({
      "main.tsp": "namespace Pets; model Dog { name: string; }",
    });
    const output = generatePython(result.program);
    assert.ok(output !== undefined);
    const mod = output.modules.find((m) => m.name === "pets");
    assert.ok(mod !== undefined);

    mod.decls.push({
      kind: "dataclass",
      name: "Extra",
      params: [],
      fields: [{ name: "id", type: { kind: "con", name: "int", args: [] }, optional: false }],
      exported: true,
    });
    const text = renderModule(mod);
    assert.ok(text.includes("class Extra:"), text);
    assert.ok(text.includes("    id: int"), text);
    assert.ok(text.includes('    "Extra",'), text);
  });
});

describe("decorator readers on template declarations", () => {
  it("read @python_name and @extern_python, which the compiler does not run on a template", async () => {
    const [result] = await emitPython().compileAndDiagnose({
      "main.tsp": `namespace Pets;
@python_name("Renamed") model Page<T> { item: T }
@extern_python("acme.models.Box") model Box<T> { value: T }
model Plain { name: string }`,
    });
    const pets = result.program.getGlobalNamespaceType().namespaces.get("Pets");
    assert.ok(pets !== undefined);
    const page = pets.models.get("Page");
    const box = pets.models.get("Box");
    const plain = pets.models.get("Plain");
    assert.ok(page !== undefined && box !== undefined && plain !== undefined);

    assert.equal(getPythonName(result.program, page), "Renamed");
    assert.equal(getExternPython(result.program, box), "acme.models.Box");
    assert.equal(getPythonName(result.program, plain), undefined);
    assert.equal(getExternPython(result.program, plain), undefined);
  });
});

describe("getFlatten", () => {
  it("reads the separator of a template, an instance, a copy and a bare @flatten", async () => {
    const [result] = await emitPython().compileAndDiagnose({
      "main.tsp": `namespace Pets;
@flatten(":") model Interval<T> { gte?: T; lt?: T }
@flatten model Bare { name?: string }
model Copy is Interval<plainDate>;
model Wide<T> is Interval<T>;
model Plain { range?: Interval<int32> }`,
    });
    const pets = result.program.getGlobalNamespaceType().namespaces.get("Pets");
    assert.ok(pets !== undefined);
    const model = (name: string) => {
      const found = pets.models.get(name);
      assert.ok(found !== undefined, name);
      return found;
    };
    const instance = model("Plain").properties.get("range")?.type;
    assert.ok(instance?.kind === "Model");

    assert.equal(getFlatten(result.program, model("Interval")), ":");
    assert.equal(getFlatten(result.program, instance), ":");
    assert.equal(getFlatten(result.program, model("Copy")), ":");
    assert.equal(getFlatten(result.program, model("Wide")), ":");
    assert.equal(getFlatten(result.program, model("Bare")), ".");
    assert.equal(getFlatten(result.program, model("Plain")), undefined);
  });
});

describe("the root entry point", () => {
  it("exports no $-prefixed name except the compiler hooks", () => {
    // The compiler binds each exported function whose name starts with `$` as a decorator (binder.js), so
    // a new `$` export would be loaded as one. Everything else is named without the prefix.
    const dollar = Object.keys(api)
      .filter((key) => key.startsWith("$"))
      .sort();
    assert.deepEqual(dollar, [
      "$extern_python",
      "$flatten",
      "$lib",
      "$onEmit",
      "$python_dataclass",
      "$python_enum",
      "$python_error",
      "$python_name",
      "$python_str",
    ]);
  });

  it("exports the generation, rendering, reader, collector and naming API", () => {
    const functions = [
      "generatePython",
      "outputFiles",
      "buildModules",
      "modulePath",
      "packageInitPaths",
      "renderModule",
      "renderTestModule",
      "renderDecl",
      "renderType",
      "pyString",
      "docstring",
      "attributeDoc",
      "collectProgram",
      "isEmitted",
      "libraryDiagnosticSink",
      "CollectContext",
      "computeLevels",
      "checkModuleCycles",
      "checkModuleConflicts",
      "checkScopes",
      "referencedModules",
      "conNodes",
      "getPythonName",
      "getPythonEnumBase",
      "getExternPython",
      "getFlatten",
      "isValidName",
      "capitalise",
      "firstInvalidSegment",
      "parseExternPath",
    ];
    for (const name of functions) {
      assert.equal(typeof (api as Record<string, unknown>)[name], "function", name);
    }
    assert.equal(typeof api.SCALARS.string, "object");
  });
});
