import type { PyDefault } from "../ir.js";
import { atom, group, plain, flatDoc, type Doc } from "./layout.js";
import { pyString } from "./string.js";
import { renderType, type RenderContext } from "./type.js";

/**
 * A `decimal.Decimal` made from the exact text of a number, so no precision is lost. A whole number takes an integer,
 * which `ruff` prefers to a string of digits.
 */
export function decimalLiteral(text: string): string {
  return /^-?\d+$/.test(text) ? `decimal.Decimal(${text})` : `decimal.Decimal(${pyString(text)})`;
}

/**
 * Whether a default is a collection or an object, which a field takes through `dataclasses.field(default_factory=...)`,
 * so that each instance has its own. Any other default is written inline. A tuple is immutable, so it is a factory only
 * when one of its items is. A call of a new type is a factory too: its value is immutable, but `ruff` (RUF009) reports
 * a call in a dataclass default unless it can see that.
 */
export function isFactoryDefault(value: PyDefault): boolean {
  if (value.kind === "tuple") return value.items.some(isFactoryDefault);
  return value.kind === "list" || value.kind === "dict" || value.kind === "object" || value.kind === "call";
}

/** A default as a Python expression, laid out so that it can wrap. An enum member is named through its enum, as a type is. */
export function defaultDoc(value: PyDefault, ctx: RenderContext): Doc {
  switch (value.kind) {
    case "str":
      return atom(pyString(value.value));
    case "number":
      return atom(value.text);
    case "bool":
      return atom(value.value ? "True" : "False");
    case "none":
      return atom("None");
    case "decimal":
      return atom(decimalLiteral(value.text));
    case "member":
      return atom(`${renderType(value.enum, ctx)}.${value.name}`);
    case "list":
      return group(
        "[",
        "]",
        value.items.map((item) => plain(defaultDoc(item, ctx))),
      );
    case "tuple":
      // A tuple of one item needs its comma: `(1,)`.
      return {
        kind: "group",
        open: "(",
        close: ")",
        items: value.items.map((item) => plain(defaultDoc(item, ctx))),
        trailingComma: value.items.length === 1,
      };
    case "dict":
      return group(
        "{",
        "}",
        value.entries.map((entry) => ({ label: `${pyString(entry.key)}: `, value: defaultDoc(entry.value, ctx) })),
      );
    case "call":
      return group(`${renderType(value.type, ctx)}(`, ")", [plain(defaultDoc(value.value, ctx))]);
    case "object":
      return group(
        `${renderType(value.type, ctx)}(`,
        ")",
        value.args.map((arg) => ({ label: `${arg.name}=`, value: defaultDoc(arg.value, ctx) })),
      );
  }
}

/**
 * The `default_factory` of a field whose default is a factory. An empty list or dict is named by its type, `list` or
 * `dict`, which is itself a factory. Any other value is a `lambda` that builds it, so the value is made for each instance.
 */
export function factoryDoc(value: PyDefault, ctx: RenderContext): Doc {
  if (value.kind === "list" && value.items.length === 0) return atom("list");
  if (value.kind === "dict" && value.entries.length === 0) return atom("dict");
  return { kind: "lambda", body: defaultDoc(value, ctx) };
}

/** A default written inline, as a Python literal on one line. Only a value that is not a factory is written this way. */
export function renderDefault(value: PyDefault, ctx: RenderContext): string {
  return flatDoc(defaultDoc(value, ctx));
}
