import {
  getDoc,
  getErrorsDocData,
  getExamples,
  getReturnsDocData,
  getSummary,
  serializeValueAsJson,
  type Enum,
  type Model,
  type ModelProperty,
  type Operation,
  type Scalar,
  type Type,
  type Union,
  type Value,
} from "@typespec/compiler";
import { decoratorNames, docCommentLines, stringDecoratorArg, type SyntaxTarget } from "./ast.js";
import type { CollectContext } from "./context.js";

/** The types `@example` may be set on. The compiler stores examples only for these. */
type ExampleTarget = Model | Scalar | Enum | Union | ModelProperty;

function isExampleTarget(type: Type): type is ExampleTarget {
  return (
    type.kind === "Model" ||
    type.kind === "Scalar" ||
    type.kind === "Enum" ||
    type.kind === "Union" ||
    type.kind === "ModelProperty"
  );
}

/** Lines of text, one per line of the string. */
function linesOf(text: string | undefined): string[] | undefined {
  return text?.split("\n");
}

/** The paragraphs that are present, joined with a blank line between each. Absent when none is. */
function paragraphs(blocks: Array<string[] | undefined>): string[] | undefined {
  const present = blocks.filter((b): b is string[] => b !== undefined && b.length > 0);
  if (present.length === 0) return undefined;
  return present.flatMap((block, i) => (i === 0 ? block : ["", ...block]));
}

/**
 * The text of the doc comment or `@doc` of a declaration or member. `@doc` on a template declaration is read
 * from the syntax, since the compiler does not run it.
 */
function bodyOf(ctx: CollectContext, type: Type, node: SyntaxTarget | undefined): string[] | undefined {
  return linesOf(stringDecoratorArg(node, "doc")) ?? docCommentLines(node) ?? linesOf(getDoc(ctx.program, type));
}

/** The `@summary` of a declaration or member. `@summary` on a template declaration is read from the syntax. */
function summaryOf(ctx: CollectContext, type: Type, node: SyntaxTarget | undefined): string[] | undefined {
  return linesOf(getSummary(ctx.program, type) ?? stringDecoratorArg(node, "summary"));
}

/**
 * The examples of a model, scalar, enum, union or property: each is its heading, its description, and its value as
 * one line of JSON. A value that cannot be written as JSON, or an example on a template declaration, whose
 * decorators never run, is skipped with `unsupported-decorator`.
 */
function examplesOf(ctx: CollectContext, type: Type, node: SyntaxTarget | undefined): string[][] {
  const found = isExampleTarget(type) ? getExamples(ctx.program, type) : [];
  if (decoratorNames(node).filter((name) => name === "example").length > found.length) {
    ctx.report("unsupported-decorator", type, { name: "example" });
  }
  // A property's value is checked against the property's type.
  const valueType = type.kind === "ModelProperty" ? type.type : type;
  const blocks: string[][] = [];
  // The compiler applies decorators from the bottom of the source up, so the examples come last to first.
  for (const example of [...found].reverse()) {
    const json = jsonOf(ctx, example.value, valueType);
    if (json === undefined) {
      ctx.report("unsupported-decorator", type, { name: "example" });
      continue;
    }
    const heading = example.title ? `Example: ${example.title}` : "Example:";
    blocks.push([heading, ...(linesOf(example.description) ?? []), json]);
  }
  return blocks;
}

/** A TypeSpec value as one line of JSON, or `undefined` when the compiler cannot serialize it. */
function jsonOf(ctx: CollectContext, value: Value, type: Type): string | undefined {
  try {
    return JSON.stringify(serializeValueAsJson(ctx.program, value, type));
  } catch {
    return undefined;
  }
}

/**
 * The docstring text of a declaration or member: its summary, then its doc, then its examples. Paragraphs are
 * separated by a blank line.
 */
export function docOf(ctx: CollectContext, type: Type, node: SyntaxTarget | undefined): string[] | undefined {
  return paragraphs([summaryOf(ctx, type, node), bodyOf(ctx, type, node), ...examplesOf(ctx, type, node)]);
}

/**
 * A Sphinx field, such as `:returns: text`: the field, then the text, whose lines after the first are indented under
 * it. A blank line ends a field list, so a blank line of the text is left out.
 */
function fieldOf(field: string, text: readonly string[]): string[] {
  const [first = "", ...rest] = text;
  return [`:${field}: ${first}`.trimEnd(), ...rest.filter((line) => line !== "").map((line) => `    ${line}`)];
}

/**
 * The text of `@returnsDoc` or `@errorsDoc`. Only the decorator counts, not a `@returns` tag in a doc comment, which
 * the doc comment already carries. The syntax is read when the compiler did not run the decorator.
 */
function decoratorDocOf(
  ctx: CollectContext,
  op: Operation,
  node: SyntaxTarget | undefined,
  name: "returnsDoc" | "errorsDoc",
): string | undefined {
  const data = name === "returnsDoc" ? getReturnsDocData(ctx.program, op) : getErrorsDocData(ctx.program, op);
  if (data !== undefined) return data.source === "decorator" ? data.value : undefined;
  return stringDecoratorArg(node, name);
}

/** The documentation of a parameter, for the `Args:` section of a method. */
export interface ArgDoc {
  name: string;
  doc: string[];
}

/** What an HTTP client method adds to its operation's docstring. */
export interface ClientDocExtras {
  /** The route line, such as ``` ``GET /v2/positions`` ```, a paragraph after the operation's own text. */
  route: string;
  /** The documented parameters, written as an `Args:` section before `Returns:`. */
  args: readonly ArgDoc[];
  /** The Python name of the operation's `@error` model, which a Sphinx `:raises:` field names. */
  raises?: string;
}

/**
 * The sections of an operation's docstring, for `@returnsDoc`, `@errorsDoc` and a client method's parameters: one field
 * list of `:param name:`, `:returns:` and `:raises:` fields.
 */
function sectionsOf(
  ctx: CollectContext,
  op: Operation,
  node: SyntaxTarget | undefined,
  client: ClientDocExtras | undefined,
): string[] | undefined {
  const returns = decoratorDocOf(ctx, op, node, "returnsDoc");
  const errors = decoratorDocOf(ctx, op, node, "errorsDoc");
  const raises = client?.raises === undefined ? "raises" : `raises ${client.raises}`;
  const fields = [
    ...(client?.args ?? []).flatMap(({ name, doc }) => fieldOf(`param ${name}`, doc)),
    ...(returns === undefined ? [] : fieldOf("returns", returns.split("\n"))),
    ...(errors === undefined ? [] : fieldOf(raises, errors.split("\n"))),
  ];
  return fields.length === 0 ? undefined : fields;
}

/**
 * The docstring text of an operation: its summary, its doc, then its sections, from `sectionsOf`. An operation takes
 * no examples, so there are none here. A client method adds its route after the doc, and its parameters to the
 * sections.
 */
export function operationDocOf(
  ctx: CollectContext,
  op: Operation,
  node: SyntaxTarget | undefined,
  client?: ClientDocExtras,
): string[] | undefined {
  const head = paragraphs([summaryOf(ctx, op, node), bodyOf(ctx, op, node), client && [client.route]]);
  const sections = sectionsOf(ctx, op, node, client);
  if (sections === undefined) return head;
  if (head === undefined) {
    // `ruff format` takes the indentation of the lines after a docstring's first line as the margin. A docstring
    // that opens with a section heading would have its indented body moved, so it starts on a line of its own.
    return ["", ...sections];
  }
  return paragraphs([head, sections]);
}
