import type { Entry } from "../collect/context.js";

/**
 * Level of each declaration in the dependency graph. A declaration with no dependencies on other
 * declarations is level 0. Otherwise its level is one more than its highest dependency's level.
 * Declarations in one strongly connected component (mutual recursion) share a level.
 */
export function computeLevels(entries: readonly Entry[]): Map<number, number> {
  const ids = new Set(entries.map((e) => e.id));
  const deps = new Map<number, number[]>();
  for (const e of entries)
    deps.set(
      e.id,
      [...e.deps].filter((d) => ids.has(d)),
    );

  // Tarjan's algorithm: components come out in reverse topological order of the dependency edges.
  const index = new Map<number, number>();
  const low = new Map<number, number>();
  const onStack = new Set<number>();
  const stack: number[] = [];
  const component = new Map<number, number>();
  let counter = 0;
  let componentCount = 0;

  const connect = (v: number): void => {
    index.set(v, counter);
    low.set(v, counter);
    counter++;
    stack.push(v);
    onStack.add(v);
    for (const w of deps.get(v) ?? []) {
      if (!index.has(w)) {
        connect(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, index.get(w)!));
      }
    }
    if (low.get(v) === index.get(v)) {
      let w: number;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.set(w, componentCount);
      } while (w !== v);
      componentCount++;
    }
  };
  for (const e of entries) if (!index.has(e.id)) connect(e.id);

  // Components are numbered so that every dependency has a smaller number than its dependents.
  const componentDeps = new Map<number, Set<number>>();
  for (const e of entries) {
    const c = component.get(e.id)!;
    const set = componentDeps.get(c) ?? new Set<number>();
    for (const d of deps.get(e.id) ?? []) {
      const dc = component.get(d)!;
      if (dc !== c) set.add(dc);
    }
    componentDeps.set(c, set);
  }

  const componentLevel = new Map<number, number>();
  for (let c = 0; c < componentCount; c++) {
    let level = 0;
    for (const dc of componentDeps.get(c) ?? []) {
      level = Math.max(level, componentLevel.get(dc)! + 1);
    }
    componentLevel.set(c, level);
  }

  const levels = new Map<number, number>();
  for (const e of entries) levels.set(e.id, componentLevel.get(component.get(e.id)!)!);
  return levels;
}

/**
 * How far each declaration is from the top of its inheritance chain: 0 for a class with no base class, and one more
 * than its base's depth otherwise. A base class is defined before the class that extends it, even when the two
 * refer to each other and so share a level. TypeSpec rejects a cycle of `extends`, so the chain always ends.
 */
export function inheritanceDepths(entries: readonly Entry[]): Map<number, number> {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const depths = new Map<number, number>();
  const depthOf = (id: number): number => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    const base = byId.get(id)?.base;
    const depth = base === undefined || !byId.has(base) ? 0 : depthOf(base) + 1;
    depths.set(id, depth);
    return depth;
  };
  for (const e of entries) depthOf(e.id);
  return depths;
}
