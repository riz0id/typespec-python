import type { Enum } from "@typespec/compiler";
import { getPythonEnumBase } from "../decorators.js";
import type { PyDecl, PyEnum } from "../ir.js";
import type { EnumBase } from "../names.js";
import { docWithNotes } from "./ast.js";
import { checkMember } from "./checks.js";
import type { CollectContext, Entry } from "./context.js";
import { docOf } from "./docs.js";
import { valueLevelName } from "./naming.js";

/** The bases whose members are integers. Without a TypeSpec value, their members are `enum.auto()`. */
const INTEGER_BASES: ReadonlySet<EnumBase> = new Set<EnumBase>(["IntEnum", "Flag", "IntFlag"]);

/**
 * Why a member's value cannot be a value of `base`, or `undefined` when it can. `explicit` is false
 * when the member has no TypeSpec value: its value is then its name, or `enum.auto()` for an integer base.
 */
function enumValueProblem(base: EnumBase, value: string | number, explicit: boolean): string | undefined {
  if (base === "StrEnum") return typeof value === "string" ? undefined : "must have a string value";
  if (!explicit || !INTEGER_BASES.has(base)) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) return "must have an integer value";
  if (value < 0 && base !== "IntEnum") return "must not have a negative value";
  return undefined;
}

/**
 * Convert an enum to an `enum` subclass, the base chosen by `@python_enum` (default `Enum`). A
 * member's value is its TypeSpec value, or its name when it has none. A spread member (`...Other`)
 * is already among the enum's members.
 */
export function convertEnum(ctx: CollectContext, entry: Entry, en: Enum): PyDecl[] | undefined {
  const base = getPythonEnumBase(ctx.program, en);
  const members: PyEnum["members"] = [];
  const seen = new Set<string>();
  let failed = false;
  for (const member of en.members.values()) {
    checkMember(ctx, member.node);
    const name = valueLevelName(ctx, member, member.name);
    if (name === undefined) {
      failed = true;
      continue;
    }
    if (seen.has(name)) {
      ctx.report("name-clash", member, { level: "value-level", name, module: entry.module });
      failed = true;
      continue;
    }
    const value = member.value ?? member.name;
    const explicit = member.value !== undefined;
    const problem = enumValueProblem(base, value, explicit);
    if (problem !== undefined) {
      ctx.report("invalid-enum-value", member, { enum: entry.name, base, member: member.name, reason: problem });
      failed = true;
      continue;
    }
    seen.add(name);
    const auto = !explicit && INTEGER_BASES.has(base);
    members.push({
      name,
      value: auto ? undefined : value,
      doc: docWithNotes(docOf(ctx, member, member.node)),
    });
  }
  if (failed) return undefined;

  return [
    {
      kind: "enum",
      name: entry.name,
      base,
      members,
      doc: docWithNotes(docOf(ctx, en, en.node), [], entry.deprecated),
      exported: entry.exported,
    },
  ];
}
