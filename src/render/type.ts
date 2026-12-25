import type { PyLiteralValue, PyType } from "../ir.js";
import { pyString } from "./string.js";

/** What the renderer needs to know about the module it is printing. */
export interface RenderContext {
  /** The module being printed. Names declared in it are written unqualified. */
  module: string;
}

/** The text of a type annotation, as it appears in this module. */
export function renderType(type: PyType, ctx: RenderContext): string {
  switch (type.kind) {
    case "con": {
      const head = type.module === undefined || type.module === ctx.module ? type.name : `${type.module}.${type.name}`;
      if (type.args.length === 0) return head;
      return `${head}[${type.args.map((t) => renderType(t, ctx)).join(", ")}]`;
    }
    case "var":
      return type.name;
    case "list":
      return `list[${renderType(type.elem, ctx)}]`;
    case "dict":
      return `dict[${renderType(type.key, ctx)}, ${renderType(type.value, ctx)}]`;
    case "tuple":
      // `tuple[()]` is the empty tuple: `tuple[]` is not valid Python.
      return type.items.length === 0 ? "tuple[()]" : `tuple[${type.items.map((t) => renderType(t, ctx)).join(", ")}]`;
    case "union":
      return type.items.map((t) => renderType(t, ctx)).join(" | ");
    case "literal":
      return `typing.Literal[${type.values.map((v) => renderLiteralValue(v, ctx)).join(", ")}]`;
    case "none":
      return "None";
  }
}

/** A value of a `typing.Literal`, written as a Python literal. An enum member is written by its enum's name. */
function renderLiteralValue(value: PyLiteralValue, ctx: RenderContext): string {
  switch (value.kind) {
    case "str":
      return pyString(value.value);
    case "int":
      return value.text;
    case "bool":
      return value.value ? "True" : "False";
    case "member":
      return `${renderType(value.enum, ctx)}.${value.name}`;
  }
}
