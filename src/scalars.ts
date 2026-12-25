/**
 * Built-in TypeSpec scalars and intrinsics, mapped to Python types.
 * See design/scalar-type-mapping.md.
 */
export interface ScalarMapping {
  /** Module the type comes from, imported qualified. Absent for builtins, which are written bare. */
  module?: string;
  name: string;
  /** Why the mapping cannot represent every value, when it cannot. Reported as `lossy-mapping`. */
  lossy?: string;
  /** A note for the field's docstring, when the mapping does not enforce the TypeSpec type. */
  note?: string;
}

const RANGE_NOTE = (type: string) => `TypeSpec ${type}: the range is not enforced.`;

/** The Python type of TypeSpec `numeric`, set by the `numeric-type` option. */
export type NumericType = "decimal" | "float";

/** The mapping of `numeric` for each `numeric-type`. Both are lossy. */
export const NUMERIC: Readonly<Record<NumericType, ScalarMapping>> = {
  decimal: {
    module: "decimal",
    name: "Decimal",
    lossy: "Decimal is the supertype of every numeric type, so a value may not fit a more specific one.",
  },
  float: {
    name: "float",
    lossy: "Python float is 64-bit, so a value with more digits, or a larger one, may not be exact.",
  },
};

/** The mapping of a built-in scalar by its TypeSpec name. `numeric` depends on the `numeric-type` option. */
export function scalarMapping(name: string, numeric: NumericType): ScalarMapping | undefined {
  return name === "numeric" ? NUMERIC[numeric] : SCALARS[name];
}

/** Whether a built-in scalar is a `decimal.Decimal` under the `numeric-type` option. */
export function isDecimalScalar(name: string, numeric: NumericType): boolean {
  return scalarMapping(name, numeric)?.module === "decimal";
}

export const SCALARS: Readonly<Record<string, ScalarMapping>> = {
  integer: { name: "int" },
  int8: { name: "int", note: RANGE_NOTE("int8") },
  int16: { name: "int", note: RANGE_NOTE("int16") },
  int32: { name: "int", note: RANGE_NOTE("int32") },
  int64: { name: "int", note: RANGE_NOTE("int64") },
  safeint: { name: "int", note: RANGE_NOTE("safeint") },
  uint8: { name: "int", note: RANGE_NOTE("uint8") },
  uint16: { name: "int", note: RANGE_NOTE("uint16") },
  uint32: { name: "int", note: RANGE_NOTE("uint32") },
  uint64: { name: "int", note: RANGE_NOTE("uint64") },
  float: { name: "float" },
  float32: { name: "float", note: "TypeSpec float32: Python floats are 64-bit." },
  float64: { name: "float" },
  decimal: { module: "decimal", name: "Decimal" },
  decimal128: { module: "decimal", name: "Decimal" },

  plainDate: { module: "datetime", name: "date" },
  plainTime: { module: "datetime", name: "time" },
  utcDateTime: { module: "datetime", name: "datetime" },
  offsetDateTime: {
    module: "datetime",
    name: "datetime",
    lossy: "Only the UTC offset is kept, as tzinfo; the text of the original value is not.",
  },
  duration: {
    module: "datetime",
    name: "timedelta",
    lossy: "ISO durations with months or years cannot be represented.",
  },

  string: { name: "str" },
  url: { name: "str" },
  bytes: { name: "bytes" },

  boolean: { name: "bool" },
};
