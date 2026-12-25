import { getSourceLocation, type DiagnosticTarget } from "@typespec/compiler";
import { SyntaxKind } from "@typespec/compiler/ast";
import type { PyDoc } from "../ir.js";

/**
 * Syntax of a declaration or member, read directly from the AST. Decorators on a template
 * declaration are not run (TypeSpec applies them to instances only), so `@doc` and
 * `@python_name` are read from the syntax as well.
 */
export interface Syntax {
  decorators?: readonly unknown[];
  directives?: readonly unknown[];
  docs?: readonly { pos: number; end: number }[];
  modifierFlags?: number;
}

/** The syntax of a declaration or member. It is also the target of a diagnostic reported on it. */
export type SyntaxTarget = Syntax & DiagnosticTarget;

/** The names of a declaration's template parameters, read from its syntax. */
export function templateParamNames(node: object): string[] {
  const params = (node as { templateParameters?: readonly { id: { sv: string } }[] }).templateParameters;
  return params?.map((p) => p.id.sv) ?? [];
}

/** Name of a decorator or directive: the identifier after `@` or `#`. */
function syntaxName(item: unknown): string | undefined {
  const target = (item as { target?: { sv?: unknown } }).target;
  return typeof target?.sv === "string" ? target.sv : undefined;
}

/** The first argument of a decorator or directive, when it is a string literal. */
function stringArg(item: unknown): string | undefined {
  const arg = (item as { arguments?: Array<{ kind: SyntaxKind; value?: unknown }> }).arguments?.[0];
  return arg !== undefined && arg.kind === SyntaxKind.StringLiteral && typeof arg.value === "string"
    ? arg.value
    : undefined;
}

/**
 * The spelling of the first argument of the first decorator with this name, when that argument is a numeric
 * literal such as `-1`, `2.5` or `0x10`. The spelling is kept as written, so it parses exactly.
 */
export function numericDecoratorArg(node: Syntax | undefined, name: string): string | undefined {
  for (const dec of node?.decorators ?? []) {
    if (syntaxName(dec) !== name) continue;
    const arg = (dec as { arguments?: Array<{ kind: SyntaxKind; valueAsString?: unknown }> }).arguments?.[0];
    return arg !== undefined && arg.kind === SyntaxKind.NumericLiteral && typeof arg.valueAsString === "string"
      ? arg.valueAsString
      : undefined;
  }
  return undefined;
}

/** Names of the decorators written on a declaration or member, in source order. */
export function decoratorNames(node: Syntax | undefined): string[] {
  return (node?.decorators ?? []).map(syntaxName).filter((n): n is string => n !== undefined);
}

/** The string argument of the first decorator with this name, if any. */
export function stringDecoratorArg(node: Syntax | undefined, name: string): string | undefined {
  for (const dec of node?.decorators ?? []) {
    if (syntaxName(dec) === name) return stringArg(dec);
  }
  return undefined;
}

/** Names of the directives written on a declaration or member. */
export function directiveNames(node: Syntax | undefined): string[] {
  return (node?.directives ?? []).map(syntaxName).filter((n): n is string => n !== undefined);
}

/** The message of `#deprecated "message"`, if written. */
export function deprecatedMessage(node: Syntax | undefined): string | undefined {
  for (const dir of node?.directives ?? []) {
    if (syntaxName(dir) === "deprecated") return stringArg(dir) ?? "";
  }
  return undefined;
}

/** Whether the declaration has the `internal` modifier, which leaves it out of `__all__`. */
export function isInternal(node: Syntax | undefined): boolean {
  // The value of ModifierFlags.Internal in @typespec/compiler.
  const INTERNAL = 4;
  return ((node?.modifierFlags ?? 0) & INTERNAL) !== 0;
}

/**
 * The raw text of a `/** ... *\/` doc comment, without its delimiters and leading asterisks.
 * Block tags such as `@param` are kept as plain text.
 */
export function docCommentLines(node: SyntaxTarget | undefined): string[] | undefined {
  const docs = node?.docs ?? [];
  if (docs.length === 0 || node === undefined) return undefined;
  const text = getSourceLocation(node)?.file.text;
  if (text === undefined) return undefined;

  const lines: string[] = [];
  for (const doc of docs) {
    const body = text
      .slice(doc.pos, doc.end)
      .replace(/^\/\*\*/, "")
      .replace(/\*\/$/, "");
    for (const raw of body.split(/\r?\n/)) {
      lines.push(raw.replace(/^\s*\*? ?/, "").replace(/\s+$/, ""));
    }
  }
  while (lines.length > 0 && lines[0] === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.length === 0 ? undefined : lines;
}

/**
 * The docstring of a declaration or member: its doc lines, then any lossy or range notes, then a
 * `Deprecated:` paragraph. Paragraphs are separated by a blank line.
 */
export function docWithNotes(doc: string[] | undefined, notes: string[] = [], deprecated?: string): PyDoc | undefined {
  const lines: string[] = [...(doc ?? [])];
  if (notes.length > 0 && lines.length > 0) lines.push("");
  lines.push(...notes);
  if (deprecated !== undefined) {
    if (lines.length > 0) lines.push("");
    lines.push(deprecated === "" ? "Deprecated." : `Deprecated: ${deprecated}`);
  }
  return lines.length === 0 ? undefined : lines;
}
