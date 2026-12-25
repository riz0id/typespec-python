/*
 * A downstream emitter, written against the package as an installed dependency would be. `npm run build`
 * compiles it after the package itself, with `tsc -p test/consumer`, so it checks the `.d.ts` surface of
 * `dist/`. It imports from the root, and through two deep paths: one with `.js`, one without.
 */
import type { Program } from "@typespec/compiler";
import { generatePython, outputFiles, renderModule, type PyModule } from "typespec-python";
import type { CollectContext } from "typespec-python/collect/context.js";
import { getPythonName } from "typespec-python/decorators";

/** The paths of the files a downstream emitter would write for `program`, or `undefined` on an error. */
export function modulePaths(program: Program): string[] | undefined {
  const codes: string[] = [];
  const output = generatePython(program, {}, (diagnostic) => codes.push(diagnostic.code));
  return output === undefined ? undefined : outputFiles(output).map((file) => file.path);
}

/** The text of one module, after a downstream emitter has changed its declarations. */
export function text(mod: PyModule): string {
  return renderModule(mod);
}

/** The Python name of a type, as the package reads `@python_name`. */
export function nameOf(program: Program, type: Parameters<typeof getPythonName>[1]): string | undefined {
  return getPythonName(program, type);
}

/** The collector's context type, for a downstream emitter that drives the collector itself. */
export type Context = CollectContext;
