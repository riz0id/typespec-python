import type {
  PyAlias,
  PyCheck,
  PyClient,
  PyClientMethod,
  PyDataclass,
  PyDecl,
  PyDoc,
  PyEnum,
  PyField,
  PyMethod,
  PyNewType,
  PyProtocol,
  PyStrPart,
  PyType,
  PyTypeParam,
} from "../ir.js";
import { decimalLiteral, defaultDoc, factoryDoc, isFactoryDefault, renderDefault } from "./default.js";
import { assignmentLines, atom, group, layoutLines, LINE_LENGTH, plain, type Doc, type Item } from "./layout.js";
import { renderType, type RenderContext } from "./type.js";
import { pyString } from "./string.js";

export { pyString };

/** The first parameter of every method the emitter writes: `self`, annotated as the class it is called on. */
export const SELF = "self: typing.Self";

/** `"""`-delimited docstring lines at an indent. Backslashes and quotes are escaped. */
export function docstring(doc: PyDoc, indent: string): string[] {
  const escaped = doc.map((line) => line.replace(/\\/g, "\\\\").replace(/"/g, '\\"'));
  if (escaped.length === 1) return [`${indent}"""${escaped[0]}"""`];
  return [
    `${indent}"""${escaped[0]}`,
    ...escaped.slice(1).map((line) => (line === "" ? "" : `${indent}${line}`)),
    `${indent}"""`,
  ];
}

/** `#:` comment lines, which Sphinx reads as the documentation of the next name. */
export function attributeDoc(doc: PyDoc, indent: string): string[] {
  return doc.map((line) => (line === "" ? `${indent}#:` : `${indent}#: ${line}`));
}

/** One type parameter: its name, then `: Bound` and `= Default` when it has them. */
function typeParam(param: PyTypeParam, ctx: RenderContext): string {
  const bound = param.bound === undefined ? "" : `: ${renderType(param.bound, ctx)}`;
  const fallback = param.default === undefined ? "" : ` = ${renderType(param.default, ctx)}`;
  return `${param.name}${bound}${fallback}`;
}

/** `[T, U: Pet = Dog]` for type parameters, or the empty string. */
function typeParams(params: PyTypeParam[], ctx: RenderContext): string {
  return params.length === 0 ? "" : `[${params.map((param) => typeParam(param, ctx)).join(", ")}]`;
}

/**
 * The lines of a class: its header, then its body. Each block of the body is a docstring or a group
 * of members; blocks are separated by a blank line. `emptyBody` is written when there is no block.
 */
function classLines(header: string[], blocks: string[][], emptyBody: string): string[] {
  const body = blocks.filter((b) => b.length > 0).flatMap((b, i) => (i === 0 ? b : ["", ...b]));
  return [...header, ...(body.length === 0 ? [emptyBody] : body)];
}

/** The docstring of a class, indented, or no lines when it has none. */
function docBlock(doc: PyDoc | undefined): string[] {
  return doc ? docstring(doc, "    ") : [];
}

/** The entries of a field's `metadata` for the HTTP runtime: its JSON name, its response header and its encoding. */
function metadataEntries(field: PyField): Item[] {
  const entries: Item[] = [];
  if (field.jsonName !== undefined)
    entries.push({ label: `${pyString("json")}: `, value: atom(pyString(field.jsonName)) });
  if (field.header !== undefined)
    entries.push({ label: `${pyString("header")}: `, value: atom(pyString(field.header)) });
  if (field.encode !== undefined)
    entries.push({ label: `${pyString("encode")}: `, value: atom(pyString(field.encode)) });
  return entries;
}

/**
 * The call of a field that takes `dataclasses.field(...)`, because it has a factory, is `@secret`, or has a wire name.
 * A factory is `default_factory=`, and any other default is `default=`: the property's own value, or `None` for an
 * optional property. A `@secret` field adds `repr=False`, so `repr()` leaves it out. A JSON name, a response header
 * or an encoding is `metadata=`, which the HTTP runtime reads.
 */
function fieldCall(field: PyField, ctx: RenderContext): Doc {
  const items: Item[] = [];
  if (field.default !== undefined && isFactoryDefault(field.default)) {
    items.push({ label: "default_factory=", value: factoryDoc(field.default, ctx) });
  } else {
    const value =
      field.default !== undefined ? defaultDoc(field.default, ctx) : field.optional ? atom("None") : undefined;
    if (value !== undefined) items.push({ label: "default=", value });
  }
  if (field.secret) items.push(plain(atom("repr=False")));
  const metadata = metadataEntries(field);
  if (metadata.length > 0) items.push({ label: "metadata=", value: group("{", "}", metadata) });
  return group("dataclasses.field(", ")", items);
}

/**
 * The line of a field: its name, its type and its default. The default is the property's own value when it has one,
 * else `None` for an optional property. A field with a factory, a `@secret` field, or a field with a wire name is a
 * `dataclasses.field(...)` call, wrapped as `ruff format` wraps it when the line is too long.
 */
function fieldLines(field: PyField, type: string, ctx: RenderContext): string[] {
  const head = `    ${field.name}: ${type}`;
  // A class variable is not a field, so its value is written in the class as it is, never as a factory.
  if (field.classVar) {
    const value = field.default !== undefined ? renderDefault(field.default, ctx) : undefined;
    return [value === undefined ? head : `${head} = ${value}`];
  }
  const factory = field.default !== undefined && isFactoryDefault(field.default);
  if (!field.secret && !factory && metadataEntries(field).length === 0) {
    const value = field.default !== undefined ? renderDefault(field.default, ctx) : field.optional ? "None" : undefined;
    return [value === undefined ? head : `${head} = ${value}`];
  }
  return assignmentLines("    ", `${field.name}: ${type} = `, fieldCall(field, ctx));
}

function renderField(field: PyField, ctx: RenderContext): string[] {
  const lines: string[] = [];
  if (field.doc) lines.push(...attributeDoc(field.doc, "    "));
  const type = renderType(field.type, ctx);
  lines.push(...fieldLines(field, field.classVar ? `typing.ClassVar[${type}]` : type, ctx));
  return lines;
}

/** Whether a field has a check, so its class checks it in `__post_init__`. */
export function hasChecks(field: PyField): boolean {
  return (field.checks?.length ?? 0) > 0;
}

/**
 * A bound as a Python expression: a `Decimal` for a decimal field, so the comparison is exact, else a number.
 */
function boundLiteral(check: PyCheck): string {
  return check.decimal ? decimalLiteral(check.value) : check.value;
}

/** The words of a bound in a message: "at least", "greater than", and so on. */
function boundWords(check: PyCheck): string {
  if (check.side === "min") return check.exclusive ? "greater than" : "at least";
  return check.exclusive ? "less than" : "at most";
}

/**
 * The comparison that raises: a value on the wrong side of a bound. An exclusive bound also raises on its own
 * value, so the comparison includes equality.
 */
function failsWhen(check: PyCheck): string {
  if (check.side === "min") return check.exclusive ? "<=" : "<";
  return check.exclusive ? ">=" : ">";
}

/**
 * The message of a check. It names the field and the bound, and gives the value. A length is "length" for a
 * string and an array alike, so the message needs no plural.
 */
function checkMessage(name: string, check: PyCheck): string {
  if (check.subject === "length") {
    return `${name} length must be ${boundWords(check)} ${check.value}, got {builtins.len(self.${name})}`;
  }
  return `${name} must be ${boundWords(check)} ${check.value}, got {self.${name}!r}`;
}

/** Whether a type takes `None`. A field of such a type is checked only when it is set. */
function acceptsNone(type: PyType): boolean {
  return type.kind === "none" || (type.kind === "union" && type.items.some((t) => t.kind === "none"));
}

/**
 * The lines that raise `builtins.ValueError` when every part of the condition holds. `builtins` is
 * qualified, so that a declaration named `ValueError` cannot shadow it. Lines too long for the line length
 * are wrapped as `ruff format` wraps them: the condition's `and`s go one per line, and the message goes on
 * a line of its own.
 */
/**
 * One part of a wrapped condition, on lines of its own. A part too long for one line is split before its
 * comparison operator, as `ruff format` splits it: the operand on one line, the operator and its bound on the next.
 */
function conditionLines(prefix: string, part: string): string[] {
  const line = `            ${prefix}${part}`;
  const split = part.search(/ (<=|>=|<|>) /);
  if (line.length <= LINE_LENGTH || split === -1) return [line];
  return [`            ${prefix}${part.slice(0, split)}`, `            ${part.slice(split + 1)}`];
}

function raiseIf(parts: string[], message: string): string[] {
  const ifLine = `        if ${parts.join(" and ")}:`;
  const ifLines =
    ifLine.length <= LINE_LENGTH
      ? [ifLine]
      : ["        if (", ...parts.flatMap((p, i) => conditionLines(i === 0 ? "" : "and ", p)), "        ):"];
  const text = `f${pyString(message)}`;
  const raiseLine = `            raise builtins.ValueError(${text})`;
  const raiseLines =
    raiseLine.length <= LINE_LENGTH
      ? [raiseLine]
      : ["            raise builtins.ValueError(", `                ${text}`, "            )"];
  return [...ifLines, ...raiseLines];
}

/**
 * The checks of one field, in the order the field carries them. A field that may be None is checked only when it
 * is set.
 */
function renderChecks(field: PyField): string[] {
  const guard = acceptsNone(field.type) ? [`self.${field.name} is not None`] : [];
  return (field.checks ?? []).flatMap((check) => {
    const subject = check.subject === "length" ? `builtins.len(self.${field.name})` : `self.${field.name}`;
    return raiseIf(
      [...guard, `${subject} ${failsWhen(check)} ${boundLiteral(check)}`],
      checkMessage(field.name, check),
    );
  });
}

/**
 * The `__post_init__` of a class: each field's checks, in field order, inherited fields included. It replaces the base's,
 * so a class that redeclares an inherited field defines one even with no check, which keeps the base's checks off that field.
 * Empty when there is nothing to check and nothing to replace.
 */
function postInitLines(fields: PyField[], redeclares: boolean): string[] {
  const checks = fields.filter(hasChecks).flatMap(renderChecks);
  if (checks.length === 0 && !redeclares) return [];
  return [`    def __post_init__(${SELF}) -> None:`, ...(checks.length === 0 ? ["        pass"] : checks)];
}

/**
 * Whether a dataclass is the root of an error hierarchy: an error whose base, if any, is not an error. Only the root
 * inherits from `builtins.Exception` and defines the error methods, and its subclasses inherit them.
 */
export function isRootError(decl: PyDataclass): boolean {
  return decl.errorRoot === true;
}

/**
 * Whether a dataclass writes a method: a `__post_init__` for a check or a redeclared field, the methods of an error
 * root, or the `__str__` of a `@python_str` format. A method annotates `self`, so its module imports `typing`.
 */
export function hasMethods(decl: PyDataclass): boolean {
  return decl.fields.some(hasChecks) || (decl.redeclares ?? false) || isRootError(decl) || decl.str !== undefined;
}

/**
 * The methods of the root of an error hierarchy.
 *
 * `__str__` is the repr, which names the class and its fields. The exception's own `str()` would be empty, since the
 * dataclass `__init__` never sets its `args`. A `@secret` field is left out, as it is of `repr()`.
 *
 * `__reduce__` rebuilds the object from its `__dict__` without calling `__init__`, so pickle and `copy` can restore
 * it. Pickle would otherwise call `__init__` with the empty `args`, which fails for a required field. A `@secret`
 * field is pickled, since a pickled error must carry its fields to another process.
 *
 * A root that also extends a model takes back the identity equality and hash of an exception. Whichever order the
 * bases are in, the model's field-wise `__eq__` and `__hash__` would otherwise be found before the exception's, since
 * `builtins.Exception` defines neither of them itself.
 */
function errorMethodLines(hasModelBase: boolean, str: PyStrPart[] | undefined): string[] {
  const identity = ["    __eq__ = builtins.object.__eq__", "    __hash__ = builtins.object.__hash__", ""];
  // A `@python_str` format replaces the repr, which is the default `__str__` of an error root.
  const text =
    str === undefined
      ? [`    def __str__(${SELF}) -> str:`, "        return builtins.repr(self)"]
      : strMethodLines(str);
  return [
    ...(hasModelBase ? identity : []),
    ...text,
    "",
    `    def __reduce__(${SELF}) -> tuple[object, ...]:`,
    "        return (type(self).__new__, (type(self),), self.__dict__)",
  ];
}

/**
 * The quote a string literal of `text` takes, as `ruff format` chooses it: a double quote, unless the text has more double
 * quotes than single ones. The choice is made over all the text of one literal, so that its escapes match ruff's.
 */
function quoteFor(text: string): '"' | "'" {
  const doubles = text.split('"').length - 1;
  const singles = text.split("'").length - 1;
  return doubles > singles ? "'" : '"';
}

/**
 * The body of a string literal for `text`, escaped for `quote`. An f-string doubles its braces, since they are placeholders
 * otherwise. Escapes come from `pyString`: a double quote is escaped there, which a single-quoted literal does not need.
 */
function literalBody(text: string, quote: '"' | "'", fstring: boolean): string {
  let body = pyString(text).slice(1, -1);
  if (quote === "'") body = body.replace(/\\"/g, '"').replace(/'/g, "\\'");
  return fstring ? body.replace(/\{/g, "{{").replace(/\}/g, "}}") : body;
}

/** A placeholder of an f-string: `{self.name}`, with its conversion and format spec when it has them. */
function fStringField(part: Extract<PyStrPart, { field: string }>): string {
  return `{self.${part.field}${part.conv === undefined ? "" : `!${part.conv}`}${part.spec === undefined ? "" : `:${part.spec}`}}`;
}

/** A string literal of plain text, quoted as `ruff format` quotes it. */
function plainLiteral(text: string): string {
  const quote = quoteFor(text);
  return `${quote}${literalBody(text, quote, false)}${quote}`;
}

/**
 * The `__str__` a `@python_str` format gives: an f-string over `self` when it has a placeholder, else a plain string. A
 * format too long for one line is wrapped as implicit concatenation in parentheses, since `ruff format` will not split a
 * string. Each placeholder is a piece of its own, and so is each run of text that a line cannot hold. A piece of text is a
 * plain string, so its braces are written as they are.
 */
export function strMethodLines(parts: PyStrPart[]): string[] {
  const head = `    def __str__(${SELF}) -> str:`;
  const indent = "        return ";
  const text = parts.map((p) => ("text" in p ? p.text : "")).join("");
  if (parts.every((p) => "text" in p)) {
    return [head, `${indent}${plainLiteral(text)}`];
  }
  const quote = quoteFor(text);
  const body = parts.map((p) => ("text" in p ? literalBody(p.text, quote, true) : fStringField(p))).join("");
  const oneLine = `${indent}f${quote}${body}${quote}`;
  if (oneLine.length <= LINE_LENGTH) return [head, oneLine];
  // A wrapped line holds its indent and quotes, so a literal's text takes the rest of the line.
  const wrapped = parts.flatMap((p) => ("text" in p ? textPieces(p.text) : [`f"${fStringField(p)}"`]));
  return [head, `${indent}(`, ...wrapped.map((piece) => `            ${piece}`), "        )"];
}

/**
 * Literal text as plain string pieces that each fit a wrapped line. Each piece is a whole number of characters, so no escape
 * sequence is split.
 */
function textPieces(text: string): string[] {
  const budget = LINE_LENGTH - 12;
  const pieces: string[] = [];
  let current = "";
  for (const ch of text) {
    if (current !== "" && plainLiteral(current + ch).length > budget) {
      pieces.push(plainLiteral(current));
      current = ch;
    } else {
      current += ch;
    }
  }
  if (current !== "") pieces.push(plainLiteral(current));
  return pieces;
}

function renderDataclass(decl: PyDataclass, ctx: RenderContext): string[] {
  // The root of an error hierarchy is an exception, and a subclass of the model it extends. `errorOrder` puts the
  // exception before the model (the default) or after it.
  const exception = isRootError(decl) ? ["builtins.Exception"] : [];
  const model = decl.base === undefined ? [] : [renderType(decl.base, ctx)];
  const bases = decl.errorOrder === "after" ? [...model, ...exception] : [...exception, ...model];
  const base = bases.length === 0 ? "" : `(${bases.join(", ")})`;
  // An exception is not frozen: Python and `concurrent.futures` assign `__traceback__` on the exceptions they raise.
  // It keeps the identity equality and hash of an exception, rather than the field-wise ones of a model. A mutable
  // model keeps field-wise equality, so `dataclasses` makes it unhashable.
  const decorator = decl.exception
    ? "@dataclasses.dataclass(eq=False, kw_only=True)"
    : `@dataclasses.dataclass(frozen=${(decl.frozen ?? true) ? "True" : "False"}, kw_only=True)`;
  return classLines(
    [decorator, `class ${decl.name}${typeParams(decl.params, ctx)}${base}:`],
    [
      docBlock(decl.doc),
      decl.fields.filter((f) => !f.inherited).flatMap((f) => renderField(f, ctx)),
      postInitLines(decl.fields, decl.redeclares ?? false),
      isRootError(decl)
        ? errorMethodLines(decl.base !== undefined, decl.str)
        : decl.str
          ? strMethodLines(decl.str)
          : [],
    ],
    "    pass",
  );
}

function renderEnumMember(member: PyEnum["members"][number]): string[] {
  const value =
    member.value === undefined
      ? "enum.auto()"
      : typeof member.value === "string"
        ? pyString(member.value)
        : String(member.value);
  return [...(member.doc ? attributeDoc(member.doc, "    ") : []), `    ${member.name} = ${value}`];
}

function renderEnum(decl: PyEnum): string[] {
  return classLines(
    [`class ${decl.name}(enum.${decl.base}):`],
    [docBlock(decl.doc), decl.members.flatMap(renderEnumMember)],
    "    pass",
  );
}

/**
 * A method signature. Without a docstring the body is `...` after the signature, on its last line, as `ruff format`
 * writes it.
 */
function renderMethod(method: PyMethod, ctx: RenderContext): string[] {
  const params = [SELF, ...paramTexts(method.params, ctx)];
  const returns = renderType(method.returns, ctx);
  if (method.doc) {
    return [...defLines("    ", `def ${method.name}`, params, returns), ...docstring(method.doc, "        ")];
  }
  return defLines("    ", `def ${method.name}`, params, returns, " ...");
}

function renderProtocol(decl: PyProtocol, ctx: RenderContext): string[] {
  return classLines(
    [
      `class ${decl.name}${typeParams(decl.params, ctx)}(${[...decl.bases.map((b) => renderType(b, ctx)), "typing.Protocol"].join(", ")}):`,
    ],
    [docBlock(decl.doc), ...decl.methods.map((m) => renderMethod(m, ctx))],
    "    ...",
  );
}

function renderAlias(decl: PyAlias, ctx: RenderContext): string[] {
  const lines: string[] = [];
  if (decl.doc) lines.push(...attributeDoc(decl.doc, ""));
  lines.push(`type ${decl.name}${typeParams(decl.params, ctx)} = ${renderType(decl.target, ctx)}`);
  return lines;
}

/** A new type: `Id = typing.NewType("Id", str)`. Its first argument must be the name it is assigned to. */
function renderNewType(decl: PyNewType, ctx: RenderContext): string[] {
  const lines: string[] = [];
  if (decl.doc) lines.push(...attributeDoc(decl.doc, ""));
  lines.push(`${decl.name} = typing.NewType(${pyString(decl.name)}, ${renderType(decl.base, ctx)})`);
  return lines;
}

/**
 * A `def` statement at `indent`, laid out as `ruff format` writes it: on one line when it fits, else with its parameters
 * on one line of their own, else one parameter per line. A single parameter that does not fit on the first line is
 * written with a trailing comma. `trailing` follows the signature on its last line: ` ...` for a body of `...`.
 */
export function defLines(
  indent: string,
  head: string,
  params: readonly string[],
  returns: string,
  trailing: string = "",
): string[] {
  const signature: Doc = {
    kind: "group",
    open: `${head}(`,
    close: `) -> ${returns}:`,
    items: params.map((p) => plain(atom(p))),
    exploded: params.length === 1,
  };
  return layoutLines(indent, "", signature, trailing);
}

/**
 * The parameters of a method after `self`, each as it is written. Python does not allow a required parameter after an
 * optional one, so the parameters from the first optional one on are keyword-only, after a `*`.
 */
function paramTexts(params: PyMethod["params"], ctx: RenderContext): string[] {
  const parts: string[] = [];
  const firstOptional = params.findIndex((p) => p.optional);
  params.forEach((p, i) => {
    if (firstOptional !== -1 && i === firstOptional) parts.push("*");
    const type = renderType(p.type, ctx);
    parts.push(p.optional ? `${p.name}: ${type} = None` : `${p.name}: ${type}`);
  });
  return parts;
}

/**
 * The type a client method passes to `call`, as a run-time expression. `None` is the class `type(None)`, since
 * `call` takes a class.
 */
function responseTypeExpr(type: PyType, ctx: RenderContext): string {
  return type.kind === "none" ? "type(None)" : renderType(type, ctx);
}

/**
 * One method of a client. It passes its verb, its URL, its return type, itself and its `locals()` to `call`, and the
 * placements of its parameters when some do not take the default. A return type that is not a class is an `object` from
 * `call`, and the result is cast to it. A method that returns `None` awaits the call without returning it.
 */
function renderClientMethod(method: PyClientMethod, decl: PyClient, ctx: RenderContext): string[] {
  const returns = renderType(method.returns, ctx);
  const signature = defLines("    ", `async def ${method.name}`, [SELF, ...paramTexts(method.params, ctx)], returns);
  const args: Item[] = [
    `${renderType(decl.verbs, ctx)}.${method.verb}`,
    `self.${decl.urlField} + ${pyString(method.path)}`,
    responseTypeExpr(method.returns, ctx),
    `self.${method.name}`,
    "locals()",
  ].map((text) => plain(atom(text)));
  if (method.wire !== undefined) {
    const location = renderType(decl.location, ctx);
    const entries = method.wire.map((w) => ({
      label: `${pyString(w.name)}: `,
      // A tuple that does not fit is written one item per line.
      value: {
        ...group("(", ")", [
          plain(atom(`${location}.${w.location}`)),
          plain(atom(pyString(w.wireName))),
          // A separator is the fourth item, so a parameter with one names its encoding, or `None`.
          ...(w.encoding === undefined && w.separator === undefined
            ? []
            : [plain(atom(w.encoding === undefined ? "None" : pyString(w.encoding)))]),
          ...(w.separator === undefined ? [] : [plain(atom(pyString(w.separator)))]),
        ]),
        exploded: true,
      },
    }));
    args.push(plain(group("{", "}", entries)));
  }
  if (method.auth !== undefined) args.push({ label: "auth=", value: atom(pyString(method.auth)) });
  if (method.encoding !== undefined) args.push({ label: "encoding=", value: atom(pyString(method.encoding)) });
  let body: string[];
  if (method.returns.kind === "none") {
    body = layoutLines("        ", "await ", group("self.call(", ")", args), "");
  } else if (method.classReturn) {
    body = layoutLines("        ", "return await ", group("self.call(", ")", args), "");
  } else {
    const call = group("await self.call(", ")", args);
    body = layoutLines("        ", "return ", group("typing.cast(", ")", [plain(atom(returns)), plain(call)]), "");
  }
  return [...signature, ...(method.doc ? docstring(method.doc, "        ") : []), ...body];
}

/**
 * An HTTP client: a dataclass subclass of `AsyncServiceClient`. Its URL field defaults to the service's URL. It
 * answers `service_for` for URLs within that field and defers others to the next class, and it decodes an error
 * response as the service's `@error` model when there is one.
 */
function renderClient(decl: PyClient, ctx: RenderContext): string[] {
  const base = renderType(decl.base, ctx);
  const urlField = [
    ...(decl.urlDoc ? attributeDoc(decl.urlDoc, "    ") : []),
    `    ${decl.urlField}: str = ${pyString(decl.url)}`,
  ];
  // `within` is a function of the runtime module, next to the base class.
  const within = decl.base.kind === "con" ? renderType({ ...decl.base, name: "within" }, ctx) : "within";
  const choice = [decl.name, `if ${within}(url, self.${decl.urlField})`, "else super().service_for(url)"];
  const flatChoice = `        return ${choice.join(" ")}`;
  const serviceFor = [
    "    @typing.override",
    ...defLines("    ", "def service_for", [SELF, "url: str"], `type[${base}]`),
    ...(flatChoice.length <= LINE_LENGTH
      ? [flatChoice]
      : ["        return (", ...choice.map((part) => `            ${part}`), "        )"]),
  ];
  const decodeError =
    decl.errorType === undefined
      ? []
      : [
          "    @staticmethod",
          "    @typing.override",
          ...defLines("    ", "def decode_error", ["response: httpx.Response"], "Exception"),
          ...layoutLines(
            "        ",
            "return ",
            group(`${base}.decode_error_as(`, ")", [
              plain(atom(renderType(decl.errorType, ctx))),
              plain(atom("response")),
            ]),
            "",
          ),
        ];
  return classLines(
    ["@dataclasses.dataclass(init=False, kw_only=True, eq=False, repr=False)", `class ${decl.name}(${base}):`],
    [
      docBlock(decl.doc),
      urlField,
      serviceFor,
      decodeError,
      ...decl.methods.map((m) => renderClientMethod(m, decl, ctx)),
    ],
    "    pass",
  );
}

/** The lines of one declaration, which the module joins with blank lines. */
export function renderDecl(decl: PyDecl, ctx: RenderContext): string[] {
  switch (decl.kind) {
    case "dataclass":
      return renderDataclass(decl, ctx);
    case "enum":
      return renderEnum(decl);
    case "protocol":
      return renderProtocol(decl, ctx);
    case "alias":
      return renderAlias(decl, ctx);
    case "newtype":
      return renderNewType(decl, ctx);
    case "client":
      return renderClient(decl, ctx);
  }
}
