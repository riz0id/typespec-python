import type { Program } from "@typespec/compiler";
import { checkModuleConflicts, checkModuleCycles } from "./analyze/modules.js";
import { computeLevels, inheritanceDepths } from "./analyze/order.js";
import { checkScopes } from "./analyze/scopes.js";
import { isEmitted, type CollectContext, type DiagnosticSink } from "./collect/context.js";
import { collectProgram } from "./collect/index.js";
import type { PyModule } from "./ir.js";
import type { PythonEmitterOptions } from "./lib.js";
import { testModuleName } from "./names.js";
import { renderModule } from "./render/module.js";
import { renderTestModule } from "./render/test.js";

/** The Python generated for a program, held in memory. */
export interface PythonOutput {
  modules: PyModule[];
}

/** A file of generated output: its path relative to the output directory, and its text. */
export interface OutputFile {
  path: string;
  content: string;
}

/**
 * Group the collected declarations by module. Within a module they are ordered by dependency
 * level, then by inheritance depth, so a base class comes first, then alphabetically by name.
 */
export function buildModules(ctx: CollectContext): PyModule[] {
  const levels = computeLevels(ctx.entries);
  const depths = inheritanceDepths(ctx.entries);
  const modules = new Map<string, PyModule>();
  const sorted = ctx.entries
    .filter(isEmitted)
    .sort(
      (a, b) =>
        (levels.get(a.id) ?? 0) - (levels.get(b.id) ?? 0) ||
        (depths.get(a.id) ?? 0) - (depths.get(b.id) ?? 0) ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );
  for (const entry of sorted) {
    let mod = modules.get(entry.module);
    if (mod === undefined) {
      mod = { name: entry.module, decls: [] };
      modules.set(entry.module, mod);
    }
    mod.decls.push(...entry.decls);
  }
  return [...modules.values()];
}

/** The file a module is written to, relative to the output directory: `pets.dogs` is `pets/dogs.py`. */
export function modulePath(name: string): string {
  return `${name.split(".").join("/")}.py`;
}

/** The `__init__.py` of every package a module sits in: `pets/__init__.py` for `pets.dogs`. */
export function packageInitPaths(name: string): string[] {
  const parts = name.split(".");
  return parts.slice(0, -1).map((_, i) => `${parts.slice(0, i + 1).join("/")}/__init__.py`);
}

/**
 * Generate the Python modules for a program. Nothing is written. Returns `undefined` when an error was
 * reported, so a caller that writes files writes none, as `$onEmit` does. `sink` receives every diagnostic
 * the collector reports; without it they are reported on the program as diagnostics of this library.
 */
export function generatePython(
  program: Program,
  options: PythonEmitterOptions = {},
  sink?: DiagnosticSink,
): PythonOutput | undefined {
  const ctx = collectProgram(program, options, sink);
  checkModuleCycles(ctx);
  checkModuleConflicts(ctx);
  checkScopes(ctx);
  if (ctx.hasError) return undefined;
  return { modules: buildModules(ctx) };
}

/**
 * The files of a generated output: one per module, with the module's test module after it when a client of the
 * module has an `@opExample`, then the `__init__.py` of every package, which is empty. Paths are relative to the
 * output directory.
 */
export function outputFiles(output: PythonOutput): OutputFile[] {
  const files: OutputFile[] = [];
  const packages = new Set<string>();
  for (const mod of output.modules) {
    files.push({ path: modulePath(mod.name), content: renderModule(mod) });
    const tests = renderTestModule(mod);
    if (tests !== undefined) files.push({ path: modulePath(testModuleName(mod.name)), content: tests });
    for (const init of packageInitPaths(mod.name)) packages.add(init);
  }
  for (const init of packages) files.push({ path: init, content: "" });
  return files;
}
