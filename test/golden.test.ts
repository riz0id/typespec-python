import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { diagnosticCodes, emitPython, fixturesRoot, sharedRoot } from "./tester.js";

/**
 * Every file under `dir`, as paths relative to it with forward slashes. Python bytecode caches are
 * left out: they are not generated output, and they appear when the goldens are imported.
 */
function filesUnder(dir: string, base = dir): string[] {
  return readdirSync(dir)
    .filter((name) => name !== "__pycache__")
    .flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? filesUnder(path, base) : [relative(base, path).split("\\").join("/")];
    });
}

function fileExists(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Each fixture is a directory with TypeSpec sources, an optional `diagnostics.json` listing the
 * expected diagnostic codes (without the library prefix), an optional `options.json` of emitter
 * options, and an `expected/` tree of Python files. The emitted files must equal the expected files
 * byte for byte.
 */
const fixtures = readdirSync(fixturesRoot).filter((name) => statSync(join(fixturesRoot, name)).isDirectory());

/** The shared TypeSpec files, keyed `shared/<path>`. They are only emitted when a fixture imports them. */
const shared = Object.fromEntries(
  filesUnder(sharedRoot).map((file) => [`shared/${file}`, readFileSync(join(sharedRoot, file), "utf8")]),
);

describe("golden fixtures", () => {
  for (const name of fixtures) {
    it(name, async () => {
      const dir = join(fixturesRoot, name);
      const sources: Record<string, string> = { ...shared };
      for (const file of filesUnder(dir)) {
        // `external/` holds hand-written Python that generated code imports; it is not TypeSpec.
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
        : undefined;
      const [result, diagnostics] = await emitPython(options).compileAndDiagnose(sources);

      const expectedCodes: string[] = fileExists(join(dir, "diagnostics.json"))
        ? JSON.parse(readFileSync(join(dir, "diagnostics.json"), "utf8"))
        : [];
      assert.deepEqual(diagnosticCodes(diagnostics), expectedCodes.sort(), "diagnostic codes");

      const expectedDir = join(dir, "expected");
      const expected = Object.fromEntries(
        filesUnder(expectedDir).map((f) => [f, readFileSync(join(expectedDir, f), "utf8")]),
      );
      assert.deepEqual(Object.keys(result.outputs).sort(), Object.keys(expected).sort(), "output files");
      for (const [file, content] of Object.entries(expected)) {
        assert.equal(result.outputs[file], content, `contents of ${file}`);
      }
    });
  }
});
