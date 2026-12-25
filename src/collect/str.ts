import { walkPropertiesInherited, type Model } from "@typespec/compiler";
import { getExternPython, getPythonName, isSecretProperty } from "../decorators.js";
import type { PyField, PyStrPart } from "../ir.js";
import type { CollectContext } from "./context.js";

/** The conversions an f-string field may take: `!r`, `!s` and `!a`. */
const CONVERSIONS: ReadonlySet<string> = new Set(["r", "s", "a"]);

/** A Python identifier, which a placeholder's name must be: a TypeSpec property name. */
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The result of parsing a format: its parts, or the reason it is not valid. */
type Parsed = { parts: PyStrPart[] } | { reason: string };

/**
 * One placeholder, `name`, `name!r` or `name:spec`, without its braces. A placeholder names a property and nothing else:
 * an empty name is positional, and a dot, bracket or parenthesis would reach an expression, which the format may not carry.
 */
function parsePlaceholder(inner: string): PyStrPart | string {
  const match = /^([^!:]*)(?:!([^:]*))?(?::(.*))?$/.exec(inner);
  // The pattern matches every string, so `match` is always set.
  const [, name = "", conv, spec] = match ?? [];
  if (name === "")
    return "a placeholder must name a property, as in {key}; positional placeholders such as {} are not supported";
  if (/[.[(]/.test(name)) {
    return `"${name}" uses attribute, index or call syntax; a placeholder may only name a property`;
  }
  if (!NAME.test(name)) return `"${name}" is not a property name`;
  if (conv !== undefined && !CONVERSIONS.has(conv)) return `"!${conv}" is not a conversion; use !r, !s or !a`;
  if (spec !== undefined && /["\\]/.test(spec))
    return `the format spec of "${name}" may not contain a quote or a backslash`;
  return {
    field: name,
    ...(conv !== undefined ? { conv: conv as "r" | "s" | "a" } : {}),
    ...(spec !== undefined && spec !== "" ? { spec } : {}),
  };
}

/**
 * Parse a `@python_str` format string into literal text and placeholders. `{{` and `}}` are literal braces, as in Python.
 * Any other brace must open a placeholder that closes before another brace opens. Returns the reason on the first
 * problem it finds.
 */
export function parseStrFormat(format: string): Parsed {
  const parts: PyStrPart[] = [];
  let text = "";
  const flush = (): void => {
    if (text !== "") parts.push({ text });
    text = "";
  };
  for (let i = 0; i < format.length;) {
    const ch = format[i];
    if (ch === "{" && format[i + 1] === "{") {
      text += "{";
      i += 2;
    } else if (ch === "}" && format[i + 1] === "}") {
      text += "}";
      i += 2;
    } else if (ch === "}") {
      return { reason: "a '}' with no '{' before it; write '}}' for a literal brace" };
    } else if (ch === "{") {
      const close = format.indexOf("}", i + 1);
      if (close === -1) return { reason: "a '{' that is never closed; write '{{' for a literal brace" };
      const inner = format.slice(i + 1, close);
      if (inner.includes("{")) return { reason: "a placeholder may not contain '{'" };
      const part = parsePlaceholder(inner);
      if (typeof part === "string") return { reason: part };
      flush();
      parts.push(part);
      i = close + 1;
    } else {
      text += ch;
      i += 1;
    }
  }
  flush();
  return { parts };
}

/**
 * Resolve a parsed format against a model's fields. Each placeholder names a TypeSpec property, which is written as the field
 * of its Python name. Reports `invalid-python-str` on the model and returns `undefined` when the format does not fit the model.
 */
export function convertStr(
  ctx: CollectContext,
  model: Model,
  modelName: string,
  format: string,
  fields: PyField[],
): PyStrPart[] | undefined {
  const parsed = parseStrFormat(format);
  const fail = (reason: string): undefined => {
    ctx.report("invalid-python-str", model, { model: modelName, reason });
    return undefined;
  };
  if ("reason" in parsed) return fail(parsed.reason);

  const inherited = new Map([...walkPropertiesInherited(model)].map((p) => [p.name, p] as const));
  for (const part of parsed.parts) {
    if ("text" in part) continue;
    // A property the model declares itself wins over one it inherits under the same name.
    const prop = model.properties.get(part.field) ?? inherited.get(part.field);
    if (prop === undefined) return fail(`"${part.field}" is not a property of "${modelName}"`);
    // A property of a base the emitter does not write is not known to it, so its value cannot be named.
    const external =
      prop.model !== undefined &&
      (!ctx.isProject(prop.model) || getExternPython(ctx.program, prop.model) !== undefined);
    if (model.properties.get(part.field) !== prop && external) {
      return fail(
        `"${part.field}" is inherited from an @extern_python base, whose properties the emitter does not know`,
      );
    }
    if (isSecretProperty(ctx.program, prop)) {
      return fail(`"${part.field}" is @secret, and @secret keeps a value out of str() as it does out of repr()`);
    }
    const pyName = getPythonName(ctx.program, prop) ?? prop.name;
    if (!fields.some((f) => f.name === pyName)) return fail(`"${part.field}" is not a field of the class`);
    part.field = pyName;
  }
  return parsed.parts;
}
