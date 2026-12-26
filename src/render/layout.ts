/** The line length `ruff format` wraps at, which the generated code keeps. */
export const LINE_LENGTH = 88;

/**
 * A Python expression, laid out for wrapping. An `atom` is text that does not split. A `group` is a bracketed list,
 * dict or call: its items are separated by commas, and it is wrapped when it does not fit. A group with `trailingComma`
 * always ends its items with a comma, as a tuple of one item must: `(1,)`. A group that is `exploded` is written one
 * item per line when it is wrapped, as `ruff format` writes a tuple. A `lambda` is `lambda: ` followed by its
 * body, which wraps where the body does.
 */
export type Doc =
  | { kind: "atom"; text: string }
  | { kind: "group"; open: string; close: string; items: Item[]; trailingComma?: boolean; exploded?: boolean }
  | { kind: "lambda"; body: Doc };

/**
 * One item of a group, after its `label`: `name=` for a keyword argument, `"key": ` for a dict entry, or nothing for
 * a list item.
 */
export interface Item {
  label: string;
  value: Doc;
}

export function atom(text: string): Doc {
  return { kind: "atom", text };
}

export function group(open: string, close: string, items: Item[]): Doc {
  return { kind: "group", open, close, items };
}

/** An item with no label. */
export function plain(value: Doc): Item {
  return { label: "", value };
}

function itemFlat(item: Item): string {
  return item.label + flatDoc(item.value);
}

/** The expression on one line. */
export function flatDoc(doc: Doc): string {
  switch (doc.kind) {
    case "atom":
      return doc.text;
    case "group":
      return doc.open + doc.items.map(itemFlat).join(", ") + (doc.trailingComma ? "," : "") + doc.close;
    case "lambda":
      return `lambda: ${flatDoc(doc.body)}`;
  }
}

/**
 * The lines of `label` followed by a value, starting at `indent`. `trailing` is written after the value's last line: a
 * comma when the value is an item of a wrapped group. A value that fits stays on one line. Otherwise a group opens on the
 * first line, and its items go on one line of their own when they fit, or else one per line with a trailing comma, as
 * `ruff format` writes them. A lambda's body wraps in place, so the first line reads `default_factory=lambda: [`.
 */
export function layoutLines(indent: string, label: string, doc: Doc, trailing: string): string[] {
  const line = `${indent}${label}${flatDoc(doc)}${trailing}`;
  if (line.length <= LINE_LENGTH) return [line];
  if (doc.kind === "lambda") return layoutLines(indent, `${label}lambda: `, doc.body, trailing);
  if (doc.kind === "atom" || doc.items.length === 0) return [line];
  const opening = `${indent}${label}${doc.open}`;
  const closing = `${indent}${doc.close}${trailing}`;
  const inner = `${indent}    ${doc.items.map(itemFlat).join(", ")}`;
  // A group that keeps its trailing comma is written one item per line, as `ruff format` does for a magic comma.
  if (inner.length <= LINE_LENGTH && !doc.trailingComma && !doc.exploded) return [opening, inner, closing];
  return [opening, ...doc.items.flatMap((item) => layoutLines(`${indent}    `, item.label, item.value, ",")), closing];
}

/**
 * The lines of an assignment, `label` followed by a value, at `indent`. When the value's opening is too long for the
 * line, `ruff format` parenthesises the value instead of splitting its call, so it is written that way.
 */
export function assignmentLines(indent: string, label: string, doc: Doc): string[] {
  if (doc.kind === "group" && `${indent}${label}${doc.open}`.length > LINE_LENGTH) {
    return [`${indent}${label}(`, `${indent}    ${flatDoc(doc)}`, `${indent})`];
  }
  return layoutLines(indent, label, doc, "");
}
