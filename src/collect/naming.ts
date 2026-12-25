import type { DiagnosticTarget, Type } from "@typespec/compiler";
import { getPythonName } from "../decorators.js";
import { capitalise, isValidName } from "../names.js";
import type { CollectContext } from "./context.js";

/**
 * Check that a Python name is a valid identifier. Returns the name, or reports `invalid-python-name` on
 * `target` and returns `undefined`.
 */
export function validName(
  ctx: CollectContext,
  target: DiagnosticTarget,
  name: string,
  level: "type-level" | "value-level",
): string | undefined {
  if (isValidName(name)) return name;
  ctx.report("invalid-python-name", target, { name, level });
  return undefined;
}

/**
 * The Python name of a class-level declaration: its `@python_name`, or its TypeSpec name with the
 * first letter capitalised.
 */
export function typeLevelName(ctx: CollectContext, type: Type, tspName: string): string | undefined {
  return validName(ctx, type, getPythonName(ctx.program, type) ?? capitalise(tspName), "type-level");
}

/**
 * The Python name of a member: its `@python_name`, or its TypeSpec name copied exactly. Python
 * allows any case, so no casing rule applies.
 */
export function valueLevelName(ctx: CollectContext, type: Type, tspName: string): string | undefined {
  return validName(ctx, type, getPythonName(ctx.program, type) ?? tspName, "value-level");
}
