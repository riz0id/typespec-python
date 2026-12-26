import { createTester } from "@typespec/compiler/testing";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** The package root, which holds `package.json` and `node_modules/typespec-python`. */
export const packageRoot = resolve(here, "../..");

/** Golden fixtures live in `test/fixtures/<name>/`: TypeSpec sources, plus `expected/` Python files. */
export const fixturesRoot = resolve(packageRoot, "test/fixtures");

/**
 * TypeSpec files shared by several fixtures, in `test/shared/`. The golden runner makes them
 * available to every fixture under `shared/`, and a fixture uses one by importing it.
 */
export const sharedRoot = resolve(packageRoot, "test/shared");

/**
 * Compiles TypeSpec files with the emitter selected and `import "typespec-python"` added to
 * `main.tsp`. Returns the emitter result and every diagnostic. `@typespec/http` can be resolved, but only a
 * fixture that imports it uses it.
 */
export const pythonTester = createTester(packageRoot, {
  libraries: ["typespec-python", "@typespec/http"],
}).import("typespec-python");

/** The codes of diagnostics, without the library prefix, sorted. */
export function diagnosticCodes(diagnostics: readonly { code: string }[]): string[] {
  return diagnostics.map((d) => d.code.replace("typespec-python/", "")).sort();
}

/** The emitter, selected for the compiled program, with the emitter options given. */
export function emitPython(options?: Record<string, unknown>) {
  return pythonTester.emit("typespec-python", options);
}

/**
 * The emitter, selected for a program that does not import the library, as a project that only lists the emitter in
 * `tspconfig.yaml` is. Such a program has no `Python.Http` declarations.
 */
export function emitPythonUnimported() {
  return createTester(packageRoot, { libraries: ["typespec-python", "@typespec/http"] }).emit("typespec-python");
}
