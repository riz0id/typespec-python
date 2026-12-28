/**
 * Python naming rules shared by the collector and the renderer. Only hard keywords are invalid as
 * names; soft keywords such as `type` and `match` are ordinary identifiers.
 */

/** Hard keywords from `keyword.kwlist` (Python 3.12). */
export const PYTHON_KEYWORDS: ReadonlySet<string> = new Set([
  "False",
  "None",
  "True",
  "and",
  "as",
  "assert",
  "async",
  "await",
  "break",
  "class",
  "continue",
  "def",
  "del",
  "elif",
  "else",
  "except",
  "finally",
  "for",
  "from",
  "global",
  "if",
  "import",
  "in",
  "is",
  "lambda",
  "nonlocal",
  "not",
  "or",
  "pass",
  "raise",
  "return",
  "try",
  "while",
  "with",
  "yield",
]);

/**
 * Standard-library modules the generated code imports. A generated top-level package or a
 * declaration with one of these names would shadow the import, so each is reported. `builtins` is
 * imported only by a class that checks a bound or is the root of an error hierarchy, but it is reserved
 * for every module all the same.
 */
export const IMPORTED_STDLIB_MODULES: ReadonlySet<string> = new Set([
  "builtins",
  "dataclasses",
  "datetime",
  "decimal",
  "enum",
  "typing",
]);

/** The `enum` base classes `@python_enum` may choose, named as the members of `Python.EnumBase`. */
export const ENUM_BASES = ["Enum", "StrEnum", "IntEnum", "Flag", "IntFlag"] as const;

/** One of `ENUM_BASES`: the `enum` base class of a generated enum. */
export type EnumBase = (typeof ENUM_BASES)[number];

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Whether `name` is a valid Python identifier that is not a hard keyword. */
export function isValidName(name: string): boolean {
  return IDENTIFIER.test(name) && !PYTHON_KEYWORDS.has(name);
}

/** The first of `segments` that is not a valid name, or `undefined` when every one is. */
export function firstInvalidSegment(segments: readonly string[]): string | undefined {
  return segments.find((s) => !isValidName(s));
}

/**
 * The module that the tests of a module's clients are written to, in the same package: `pets.dogs` has
 * `pets.test_dogs`. `unittest` finds a module by the `test` at the start of its name.
 */
export function testModuleName(module: string): string {
  const parts = module.split(".");
  return [...parts.slice(0, -1), `test_${parts[parts.length - 1]}`].join(".");
}

/** Capitalise the first letter, copying the rest exactly. `dog` becomes `Dog`. */
export function capitalise(name: string): string {
  return name.length === 0 ? name : name[0].toUpperCase() + name.slice(1);
}
