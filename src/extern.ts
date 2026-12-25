import { firstInvalidSegment } from "./names.js";

/** A parsed `@extern_python` path: the module that defines the class, and the class name. */
export interface ExternPath {
  module: string;
  name: string;
}

/**
 * Split `@extern_python("acme.models.User")` at its last dot. The path needs a module and a name,
 * and every segment must be a valid identifier that is not a keyword. Returns the reason the path is
 * invalid, when it is.
 */
export function parseExternPath(path: string): ExternPath | { reason: string } {
  const dot = path.lastIndexOf(".");
  if (dot <= 0 || dot === path.length - 1) {
    return { reason: 'it must be a dotted path such as "module.Name"' };
  }
  const module = path.slice(0, dot);
  const name = path.slice(dot + 1);
  const bad = firstInvalidSegment([...module.split("."), name]);
  if (bad !== undefined) {
    return { reason: `"${bad}" is not a valid Python identifier` };
  }
  return { module, name };
}
