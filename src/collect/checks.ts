import type { Type } from "@typespec/compiler";
import { $lib } from "../lib.js";
import type { CollectContext } from "./context.js";
import { decoratorNames, directiveNames, type SyntaxTarget } from "./ast.js";

/**
 * Decorators with a Python meaning on any target. Every other decorator is skipped with `unsupported-decorator`.
 * `@example` is handled where the compiler stores an example, which `docOf` checks.
 */
const HANDLED_DECORATORS = new Set(["doc", "summary", "example", "python_name", "extern_python"]);

/** Kinds `@python_name` may name: those that become a Python class, new type, field, member or method. */
const PYTHON_NAME_KINDS: ReadonlySet<Type["kind"]> = new Set([
  "Model",
  "Enum",
  "Union",
  "Interface",
  "Scalar",
  "UnionVariant",
  "ModelProperty",
  "EnumMember",
  "Operation",
]);

/**
 * Report `@python_name` on a project target of another kind, such as a namespace or a template instance, which has no
 * Python name to set. The decorator stores its name on every target, so this reads the stored names.
 */
export function checkPythonNameTargets(ctx: CollectContext): void {
  for (const target of ctx.program.stateMap($lib.stateKeys.pythonName).keys() as Iterable<Type>) {
    if (PYTHON_NAME_KINDS.has(target.kind) || !ctx.isProject(target)) continue;
    ctx.report("unsupported-decorator", target, { name: "python_name" });
  }
}

/**
 * Report decorators written in source that have no Python meaning for this target. `extra` lists
 * decorators with a meaning on this kind of declaration only.
 */
export function checkDecorators(
  ctx: CollectContext,
  node: SyntaxTarget | undefined,
  extra: readonly string[] = [],
): void {
  if (node === undefined) return;
  for (const name of decoratorNames(node)) {
    if (HANDLED_DECORATORS.has(name) || extra.includes(name)) continue;
    ctx.report("unsupported-decorator", node, { name });
  }
}

/**
 * The checks every member gets: a model property, enum member, union variant, interface operation or
 * operation parameter. Its decorators must have a Python meaning, and every directive is reported,
 * since `#deprecated` is for declarations only. `extra` lists decorators with a meaning on this kind of
 * member only.
 */
export function checkMember(ctx: CollectContext, node: SyntaxTarget | undefined, extra: readonly string[] = []): void {
  checkDecorators(ctx, node, extra);
  if (node === undefined) return;
  for (const name of directiveNames(node)) {
    ctx.report("unsupported-directive", node, { name });
  }
}

/** On a declaration, `#deprecated` is supported and `#suppress` is not. */
export function checkDeclarationDirectives(ctx: CollectContext, node: SyntaxTarget | undefined): void {
  if (node === undefined) return;
  for (const name of directiveNames(node)) {
    if (name === "suppress") ctx.report("unsupported-directive", node, { name });
  }
}
