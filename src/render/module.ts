import type { PyField, PyModule } from "../ir.js";
import { IMPORTED_STDLIB_MODULES } from "../names.js";
import { defaultNodes, referencedModules } from "../walk.js";
import { hasChecks, hasMethods, isRootError, pyString, renderDecl } from "./decl.js";

/** The modules a module imports, each list sorted. */
interface Imports {
  /** Standard-library modules. */
  stdlib: string[];
  /** Generated modules, imported as `import pets.cats`. */
  project: string[];
}

/**
 * The imports of a module. Standard-library modules are those its annotations name, plus the ones its
 * declarations use directly: `dataclasses` for a dataclass or a client, `builtins` for a dataclass that checks a
 * bound or is an `@error`, `enum` for an enum, and `typing` for a protocol, a new type, an HTTP client or a dataclass
 * with a method, whose `self` is `typing.Self`. Generated modules are the others its annotations name: a
 * reference to a declaration in another generated module is written with its full dotted path, so the
 * import binds the top package.
 */
function importsOf(mod: PyModule): Imports {
  const referenced = referencedModules(mod.decls);
  const stdlib = new Set([...referenced].filter((m) => IMPORTED_STDLIB_MODULES.has(m)));
  for (const decl of mod.decls) {
    if (decl.kind === "dataclass") {
      stdlib.add("dataclasses");
      // `builtins` is used by the error methods and by a bound check. `decimal` is used by a check of a decimal
      // bound, which may be on an inherited field that the class does not annotate.
      if (isRootError(decl) || decl.fields.some(hasChecks)) stdlib.add("builtins");
      if (decl.fields.some((f) => f.checks?.some((c) => c.decimal))) stdlib.add("decimal");
      // A `decimal.Decimal` default, at any depth of a collection or an object's arguments, is written in the class, so the
      // module is needed for a field the class declares.
      const hasDecimalDefault = (f: PyField) =>
        f.default !== undefined && defaultNodes(f.default).some((node) => node.kind === "decimal");
      if (decl.fields.some((f) => !f.inherited && hasDecimalDefault(f))) stdlib.add("decimal");
      // A class variable is annotated `typing.ClassVar`, and the `self` of a method is `typing.Self`.
      if (decl.fields.some((f) => f.classVar) || hasMethods(decl)) stdlib.add("typing");
    }
    if (decl.kind === "enum") stdlib.add("enum");
    if (decl.kind === "protocol" || decl.kind === "newtype") stdlib.add("typing");
    // A client is a dataclass whose overrides are `typing.override`.
    if (decl.kind === "client") stdlib.add("dataclasses").add("typing");
  }
  const project = [...referenced].filter((m) => m !== mod.name && !IMPORTED_STDLIB_MODULES.has(m));
  return { stdlib: [...stdlib].sort(), project: project.sort() };
}

/** The `__all__` list: every declaration that is not `internal`, sorted as `ruff` (RUF022) expects. */
function allLines(mod: PyModule): string[] {
  const names = mod.decls
    .filter((d) => d.exported)
    .map((d) => d.name)
    .sort();
  if (names.length === 0) return ["__all__ = []"];
  return ["__all__ = [", ...names.map((n) => `    ${pyString(n)},`), "]"];
}

/** Print a module as Python source, laid out as `ruff format` would. */
export function renderModule(mod: PyModule): string {
  const ctx = { module: mod.name };
  const { stdlib, project } = importsOf(mod);

  const importLines = ["from __future__ import annotations"];
  if (stdlib.length > 0) importLines.push("", ...stdlib.map((m) => `import ${m}`));
  if (project.length > 0) importLines.push("", ...project.map((m) => `import ${m}`));

  const sections: string[] = [importLines.join("\n") + "\n\n" + allLines(mod).join("\n")];
  for (const decl of mod.decls) {
    sections.push(renderDecl(decl, ctx).join("\n"));
  }
  return sections.join("\n\n\n") + "\n";
}
