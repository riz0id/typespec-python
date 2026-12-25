import { emitFile, resolvePath, type EmitContext } from "@typespec/compiler";
import { generatePython, outputFiles } from "./generate.js";
import type { PythonEmitterOptions } from "./lib.js";

/** Called by the TypeSpec compiler when this emitter is selected, e.g. `tsp compile main.tsp --emit typespec-python`. */
export async function $onEmit(context: EmitContext<PythonEmitterOptions>): Promise<void> {
  const output = generatePython(context.program, context.options ?? {});
  if (output === undefined) return;
  for (const file of outputFiles(output)) {
    await emitFile(context.program, {
      path: resolvePath(context.emitterOutputDir, file.path),
      content: file.content,
    });
  }
}
