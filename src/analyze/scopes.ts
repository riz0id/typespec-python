import { isEmitted, type CollectContext, type Entry } from "../collect/context.js";
import { IMPORTED_STDLIB_MODULES } from "../names.js";
import { referencedModules } from "../walk.js";

/**
 * Check each module for top-level names that two declarations share (`name-clash`), and for names
 * that would shadow a module the generated code imports (`invalid-python-name`).
 *
 * A module's top-level names are its declarations' names. A union's variant classes are declarations
 * too, so they are included. Class-level names (fields, enum members, methods) are checked where
 * they are converted.
 */
export function checkScopes(ctx: CollectContext): void {
  // Per module: the entry that declares each top-level name, and the top package of each module it imports.
  const declared = new Map<string, Map<string, Entry>>();
  const importedRoots = new Map<string, Set<string>>();

  for (const entry of ctx.entries) {
    if (!isEmitted(entry)) continue;
    const names = declared.get(entry.module) ?? new Map<string, Entry>();
    declared.set(entry.module, names);
    const roots = importedRoots.get(entry.module) ?? new Set<string>();
    importedRoots.set(entry.module, roots);

    for (const decl of entry.decls) {
      const owner = names.get(decl.name);
      if (owner !== undefined && owner !== entry) {
        ctx.report("name-clash", entry.node, { level: "type-level", name: decl.name, module: entry.module });
      }
      names.set(decl.name, entry);
      if (IMPORTED_STDLIB_MODULES.has(decl.name)) {
        ctx.report("invalid-python-name", entry.node, { name: decl.name, level: "type-level" });
      }
    }
    for (const module of referencedModules(entry.decls)) {
      if (module === entry.module || IMPORTED_STDLIB_MODULES.has(module)) continue;
      roots.add(module.split(".")[0]);
    }
  }

  // `import pets.cats` binds `pets`, so a declaration named `pets` in that module would shadow it.
  for (const [module, names] of declared) {
    for (const [name, entry] of names) {
      if (importedRoots.get(module)?.has(name)) {
        ctx.report("invalid-python-name", entry.node, { name, level: "type-level" });
      }
    }
  }
}
