import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { urlFieldName } from "../src/collect/http.js";
import { diagnosticCodes, emitPython, emitPythonUnimported } from "./tester.js";

/** Codes reported for `files`, without the library prefix, sorted. */
async function codesFor(files: Record<string, string>): Promise<string[]> {
  const [, diagnostics] = await emitPython().compileAndDiagnose(files);
  return diagnosticCodes(diagnostics);
}

const cases: Array<{ name: string; code: string; expected: string[] }> = [
  {
    name: "a StrEnum with an integer value",
    code: "namespace Pets; @python_enum(Python.EnumBase.StrEnum) enum Colour { red: 1 }",
    expected: ["invalid-enum-value"],
  },
  {
    name: "a StrEnum whose members have string or no values",
    code: 'namespace Pets; @python_enum(Python.EnumBase.StrEnum) enum Colour { red: "RED", blue }',
    expected: [],
  },
  {
    name: "an IntEnum with a string value",
    code: 'namespace Pets; @python_enum(Python.EnumBase.IntEnum) enum Level { low: "1" }',
    expected: ["invalid-enum-value"],
  },
  {
    name: "an IntEnum member with no value becomes enum.auto()",
    code: "namespace Pets; @python_enum(Python.EnumBase.IntEnum) enum Level { low }",
    expected: [],
  },
  {
    name: "an IntEnum with a fractional value",
    code: "namespace Pets; @python_enum(Python.EnumBase.IntEnum) enum Level { low: 1.5 }",
    expected: ["invalid-enum-value"],
  },
  {
    name: "a Flag member with no value becomes enum.auto()",
    code: "namespace Pets; @python_enum(Python.EnumBase.Flag) enum Perm { read }",
    expected: [],
  },
  {
    name: "a Flag with a negative value",
    code: "namespace Pets; @python_enum(Python.EnumBase.Flag) enum Perm { read: 1, bad: -2 }",
    expected: ["invalid-enum-value"],
  },
  {
    name: "an IntFlag with a composite value",
    code: "namespace Pets; @python_enum(Python.EnumBase.IntFlag) enum Perm { read: 1, write: 2, all: 3 }",
    expected: [],
  },
  {
    name: "an IntEnum that spreads a string-valued enum",
    code: 'namespace Pets; enum Bit { a: "A" } @python_enum(Python.EnumBase.IntEnum) enum Level { ...Bit }',
    expected: ["invalid-enum-value"],
  },
  {
    name: "an enum with no base chosen keeps any values",
    code: 'namespace Pets; enum Colour { red: 1, blue: "BLUE", green }',
    expected: [],
  },
  {
    name: "@python_enum on a model",
    code: "namespace Pets; @python_enum(Python.EnumBase.StrEnum) model Cat { name: string; }",
    expected: ["decorator-wrong-target"],
  },
  {
    name: "@python_enum with a string instead of a Python.EnumBase member",
    code: 'namespace Pets; @python_enum("StrEnum") enum Colour { red: "RED" }',
    expected: ["invalid-argument"],
  },
  {
    name: "a model with a name that is a Python keyword",
    code: "namespace Pets; model Cat { `class`: string; }",
    expected: ["invalid-python-name"],
  },
  {
    name: "a model with a field that is a Python keyword, renamed with @python_name",
    code: 'namespace Pets; model Cat { @python_name("klass") `class`: string; }',
    expected: [],
  },
  {
    name: "a python_name that is not a valid identifier",
    code: 'namespace Pets; @python_name("not-valid") model Cat { name: string; }',
    expected: ["invalid-python-name"],
  },
  {
    name: "a namespace segment that is a standard-library module the output imports",
    code: "namespace Typing; model Cat { name: string; }",
    expected: ["invalid-python-name"],
  },
  {
    name: "a model named like an imported standard-library module",
    code: '@python_name("typing") model Cat { name: string; }',
    expected: ["invalid-python-name"],
  },
  {
    name: "two models in one module with a field of the same name",
    code: "namespace Pets; model Dog { name: string; } model Cat { name: string; }",
    expected: [],
  },
  {
    name: "a field starting with an uppercase letter is allowed",
    code: "namespace Pets; model Cat { Name: string; }",
    expected: [],
  },
  {
    name: "unknown maps to Any without a lossy warning",
    code: "namespace Pets; model Thing { v: unknown; }",
    expected: [],
  },
  {
    name: "a default value that is a literal",
    code: "namespace Pets; model Cat { lives: uint8 = 9; }",
    expected: [],
  },
  {
    name: "a default value that is a string, a number, a boolean, null or an enum member",
    code: 'namespace Pets; enum Colour { red } model Cat { name?: string = "tom"; weight: float64 = 4.5; ok: boolean = true; owner: string | null = null; colour: Colour = Colour.red; }',
    expected: [],
  },
  {
    name: "an array, an empty array and an object default",
    code: 'namespace Pets; model Size { width: int32; } model Shelf { tags: string[] = #["a"]; empty: string[] = #[]; size: Size = #{ width: 1 }; }',
    expected: [],
  },
  {
    name: "a Record default, and a decimal array default",
    code: 'namespace Pets; model Shelf { labels: Record<string> = #{ top: "x" }; prices: decimal[] = #[1.5]; }',
    expected: [],
  },
  {
    name: "an array default on a union other than T | null",
    code: 'namespace Pets; model Shelf { tags: string[] | int32 = #["a"]; }',
    expected: ["unsupported-feature"],
  },
  {
    name: "an object default of an @extern_python model",
    code: 'namespace Pets; @extern_python("acme.Size") model Size { width: int32; } model Shelf { size: Size = #{ width: 1 }; }',
    expected: ["unsupported-feature"],
  },
  {
    name: "an object default that constructs the model it is a property of",
    code: "namespace Pets; model Node { child?: Node = #{}; }",
    expected: ["unsupported-feature"],
  },
  {
    name: "a property of type never is left out",
    code: "namespace Pets; model Cat { gone: never; name: string; }",
    expected: [],
  },
  {
    name: "string, integer, boolean and enum-member literal types",
    code: 'namespace Pets; enum Colour { red, blue } model Cat { kind: "cat"; legs: 4; ok: true; colour: Colour.red; size?: "s" | "l"; }',
    expected: [],
  },
  {
    name: "a union of literal types, and an alias of one",
    code: 'namespace Pets; union Level { "low", "high" } alias Mode = "fast" | "slow";',
    expected: [],
  },
  {
    name: "a fractional number literal type",
    code: "namespace Pets; model Cat { weight: 1.5; }",
    expected: ["unsupported-type"],
  },
  {
    name: "a union of a literal type and a scalar",
    code: 'namespace Pets; model Cat { p: "a" | int32; }',
    expected: [],
  },
  {
    name: "a union of two models",
    code: "namespace Pets; model Dog {} model Cat {} model Owner { pet: Dog | Cat; }",
    expected: [],
  },
  {
    name: "an alias of a union of two models",
    code: "namespace Pets; model Dog {} model Cat {} alias Pet = Dog | Cat;",
    expected: [],
  },
  {
    name: "an alias of a union of a literal type and a scalar",
    code: 'namespace Pets; alias A = "a" | int32;',
    expected: [],
  },
  {
    name: "a union with an object-literal member",
    code: "namespace Pets; model Cat { p: { a: string } | string; }",
    expected: ["unsupported-type"],
  },
  {
    name: "an alias of a union with an object-literal member",
    code: "namespace Pets; alias A = { a: string } | string;",
    expected: ["unsupported-type"],
  },
  {
    name: "a union with a fractional number literal",
    code: "namespace Pets; model Cat { w: 1.5 | string; }",
    expected: ["unsupported-type"],
  },
  {
    name: "a template parameter constrained to a model, a union and unknown",
    code: "namespace Pets; model Pet {} model Page<T extends Pet, K extends string | int32, V extends unknown> { t: T; k: K; v: V; }",
    expected: [],
  },
  {
    name: "a template parameter constrained to a value is bounded by its type",
    code: 'namespace Pets; model Page<T extends valueof string> { name: string; } model Use { a: Page<"a">; }',
    expected: [],
  },
  {
    name: "a template parameter constrained to an object value, which has no class",
    code: "namespace Pets; model Page<T extends valueof {a: string}> { name: string; }",
    expected: ["unsupported-constraint"],
  },
  {
    name: "a template argument that is an object value",
    code: 'namespace Pets; model Page<T extends valueof unknown> { name: string; } model Use { a: Page<#{a: "x"}>; }',
    expected: ["unsupported-type"],
  },
  {
    name: "a default that reads a template parameter is a ClassVar of the instance",
    code: 'namespace Pets; model Page<D extends valueof string> { kind: string = D; } model Use { a: Page<"a">; }',
    expected: [],
  },
  {
    name: "a template parameter constrained to an object type",
    code: "namespace Pets; model Page<T extends {}> { item: T; } model Named<T extends { name: string }> { item: T; }",
    expected: ["unsupported-constraint", "unsupported-constraint"],
  },
  {
    name: "a template parameter constrained to another parameter",
    code: "namespace Pets; model Pair<T, U extends T> { t: T; u: U; }",
    expected: ["unsupported-constraint"],
  },
  {
    name: "a template parameter constrained to numeric, which is checked before its lossy mapping is",
    code: "namespace Pets; model Box<T extends numeric> { item: T; }",
    expected: ["unsupported-constraint"],
  },
  {
    name: "a template parameter constrained to a scalar with no extends",
    code: "namespace Pets; scalar Raw; model Box<T extends Raw> { item: T; }",
    expected: [],
  },
  {
    name: "a template parameter default, also one that names an earlier parameter",
    code: "namespace Pets; model Pair<A = string, B = A> { a: A; b: B; } model Use { p: Pair; q: Pair<int32>; }",
    expected: [],
  },
  {
    name: "a template parameter default with no mapping",
    code: "namespace Pets; model Box<T = { a: string }> { item: T; }",
    expected: ["unsupported-type"],
  },
  {
    name: "a union with a tuple member",
    code: "namespace Pets; model Cat { p: [int32, string] | null; }",
    expected: [],
  },
  {
    name: "a tuple with an object-literal item",
    code: "namespace Pets; model Cat { p: [int32, { a: string }]; }",
    expected: ["unsupported-type"],
  },
  {
    name: "a tuple default on a tuple property",
    code: 'namespace Pets; model Cat { p: [int32, string] = #[1, "a"]; q?: [int32] | null = #[1]; }',
    expected: [],
  },
  {
    name: "an unnamed union variant that is not a literal",
    code: 'namespace Pets; model Cat {} union U { "a", Cat }',
    expected: ["unsupported-feature", "unsupported-feature"],
  },
  {
    name: "a model that copies another with is",
    code: "namespace Pets; model Base { a: string; } model Cat is Base {}",
    expected: [],
  },
  {
    name: "a model that copies a record with is",
    code: "namespace Pets; model Cat is Record<string> { name: string; }",
    expected: ["unsupported-feature"],
  },
  {
    name: "a model that spreads a record",
    code: "namespace Pets; model Cat { ...Record<string>; }",
    expected: ["unsupported-feature"],
  },
  {
    name: "a model that extends a record",
    code: "namespace Pets; model Cat extends Record<string> { name: string; }",
    expected: ["unsupported-feature"],
  },
  {
    name: "a model that extends another, with no repeated field",
    code: "namespace Pets; model Animal { name: string; } model Dog extends Animal { breed: string; }",
    expected: [],
  },
  {
    name: "a never that redeclares an inherited property",
    code: "namespace Pets; model Animal { name: string; } model Dog extends Animal { name: never; }",
    expected: ["unsupported-feature"],
  },
  {
    name: "a never that redeclares a property the base does not declare",
    code: "namespace Pets; model Animal { name: string; } model Dog extends Animal { gone: never; }",
    expected: [],
  },
  {
    name: "a python_dataclass that matches its base's",
    code: "namespace Pets; @python_dataclass(Python.Mutability.Mutable) model Draft { title: string; } @python_dataclass(Python.Mutability.Mutable) model Post extends Draft { body: string; }",
    expected: [],
  },
  {
    name: "a python_dataclass that differs from its base's",
    code: "namespace Pets; @python_dataclass(Python.Mutability.Mutable) model Draft { title: string; } @python_dataclass(Python.Mutability.Frozen) model Post extends Draft { body: string; }",
    expected: ["invalid-python-dataclass"],
  },
  {
    name: "a python_dataclass on an error",
    code: "namespace Pets; @error @python_dataclass(Python.Mutability.Mutable) model Oops { reason: string; }",
    expected: ["unsupported-decorator"],
  },
  {
    name: "a python_dataclass on a template",
    code: "namespace Pets; @python_dataclass(Python.Mutability.Mutable) model Box<T> { value: T; }",
    expected: ["unsupported-decorator"],
  },
  {
    name: "a python_dataclass on an extern model",
    code: 'namespace Pets; @extern_python("acme.Draft") @python_dataclass(Python.Mutability.Mutable) model Draft { title: string; }',
    expected: ["invalid-extern-python"],
  },
  {
    name: "an error that extends a frozen model",
    code: "namespace Pets; model Pet { id: string; } @error model Missing extends Pet { reason: string; }",
    expected: ["invalid-error-base"],
  },
  {
    name: "an error that extends a mutable model",
    code: "namespace Pets; @python_dataclass(Python.Mutability.Mutable) model Pet { id: string; } @error model Missing extends Pet { reason: string; }",
    expected: [],
  },
  {
    name: "an error that spreads a frozen model",
    code: "namespace Pets; model Pet { id: string; } @error model Missing { ...Pet; reason: string; }",
    expected: [],
  },
  {
    name: "a model that extends an error is an error",
    code: "namespace Pets; @error model Problem { reason: string; } model Late extends Problem { when: string; }",
    expected: [],
  },
  {
    name: "a mutable model that extends an extern model, whose setting is not known",
    code: 'namespace Pets; @extern_python("acme.Animal") model Animal { name: string; } @python_dataclass(Python.Mutability.Mutable) model Dog extends Animal { breed: string; }',
    expected: [],
  },
  {
    name: "an error that extends an extern model",
    code: 'namespace Pets; @extern_python("acme.Animal") model Animal { name: string; } @error model Lost extends Animal { where: string; }',
    expected: [],
  },
  {
    name: "a model that redeclares an inherited field replaces it",
    code: "namespace Pets; model Animal { name: string; } model Dog extends Animal { name: string; }",
    expected: [],
  },
  {
    name: "two models that spread different instances of one template",
    code: "namespace Pets; model Pair<T> { first: T; } model A { ...Pair<string>; } model B { ...Pair<int32>; }",
    expected: [],
  },
  {
    name: "a decorator with no Python meaning is skipped",
    code: "namespace Pets; model Cat { @visibility(Lifecycle.Read) lives: uint8; }",
    expected: ["unsupported-decorator"],
  },
  {
    name: "@minValue and @maxValue on a numeric property are checked, not skipped",
    code: "namespace Pets; model Cat { @minValue(1) @maxValue(9) lives: uint8; }",
    expected: [],
  },
  {
    name: "@minValue on an optional property and @maxValue on a nullable one",
    code: "namespace Pets; model Cat { @minValue(0) age?: int32; @maxValue(9) weight: float64 | null; }",
    expected: [],
  },
  {
    name: "@minValue and @maxValue with decimal values on a decimal property",
    code: "namespace Pets; model Cat { @minValue(0.1) @maxValue(9.9) price: decimal; }",
    expected: [],
  },
  {
    name: "@minValue on a property of an object-literal union variant",
    code: "namespace Pets; union Shape { circle: { @minValue(0) radius: float64 }, }",
    expected: [],
  },
  {
    name: "@minValue on a property of an extern model is not checked",
    code: 'namespace Pets; @extern_python("acme.Cat") model Cat { @minValue(1) lives: uint8; }',
    expected: [],
  },
  {
    name: "@minValue on a date property is skipped",
    code: 'namespace Pets; model Cat { @minValue(utcDateTime.fromISO("2020-01-01T00:00:00Z")) born: utcDateTime; }',
    expected: ["unsupported-decorator"],
  },
  {
    name: "@minValue on a date property of a template declaration is skipped",
    code: 'namespace Pets; model Page<T> { @minValue(utcDateTime.fromISO("2020-01-01T00:00:00Z")) at: utcDateTime; items: T[]; }',
    expected: ["unsupported-decorator"],
  },
  {
    name: "@maxValue on a type parameter is skipped",
    code: "namespace Pets; model Page<T> { @maxValue(9) item: T; }",
    expected: ["unsupported-decorator"],
  },
  {
    name: "@minValue on a project scalar that extends a numeric type is checked",
    code: "namespace Pets; scalar Age extends int32; scalar Old extends Age; model Cat { @minValue(1) age: Age; @maxValue(9) old: Old | null; }",
    expected: [],
  },
  {
    name: "@minValue on an extern scalar is checked through the built-in scalar it extends",
    code: 'namespace Pets; @extern_python("acme.Age") scalar Age extends int32; scalar Old extends Age; model Cat { @minValue(1) age: Age; @minValue(1) old: Old; }',
    expected: [],
  },
  {
    name: "a bound on a template declaration is checked",
    code: "namespace Pets; model Page<T> { @minValue(-5) count: int32; items: T[]; }",
    expected: [],
  },
  {
    name: "@minValueExclusive and @maxValueExclusive on numeric properties are checked",
    code: "namespace Pets; model Cat { @minValueExclusive(0) lives: uint8; @maxValueExclusive(9) weight?: float64; @minValueExclusive(0.5) price: decimal; }",
    expected: [],
  },
  {
    name: "@minValueExclusive on a date property is skipped",
    code: 'namespace Pets; model Cat { @minValueExclusive(utcDateTime.fromISO("2020-01-01T00:00:00Z")) born: utcDateTime; }',
    expected: ["unsupported-decorator"],
  },
  {
    name: "@minLength and @maxLength on string properties are checked",
    code: "namespace Pets; model Cat { @minLength(1) @maxLength(9) name: string; @minLength(2) code?: string; @maxLength(40) homepage: url; @minLength(1) nick: string | null; }",
    expected: [],
  },
  {
    name: "@minLength on a numeric property is rejected by the compiler, which stops the emitter",
    code: "namespace Pets; model Cat { @minLength(1) lives: uint8; }",
    expected: ["decorator-wrong-target"],
  },
  {
    name: "@minLength on a project scalar that extends string is checked",
    code: "namespace Pets; scalar Name extends string; model Cat { @minLength(1) name: Name; }",
    expected: [],
  },
  {
    name: "@minItems and @maxItems on array properties are checked",
    code: "namespace Pets; model Cat { @minItems(1) @maxItems(3) tags: string[]; @minItems(0) notes?: string[]; @maxItems(2) extra: int32[] | null; }",
    expected: [],
  },
  {
    name: "@minItems on a string is rejected by the compiler, which stops the emitter",
    code: "namespace Pets; model Cat { @minItems(1) name: string; }",
    expected: ["decorator-wrong-target"],
  },
  {
    name: "@minItems and @minLength on a template declaration are checked",
    code: "namespace Pets; model Page<T> { @minItems(1) @maxItems(50) items: T[]; @minLength(1) name: string; }",
    expected: [],
  },
  {
    name: "@secret on a property is checked as a field left out of repr",
    code: "namespace Pets; model Cat { @secret token: string; @secret pin?: string; }",
    expected: [],
  },
  {
    name: "@secret on a property of a template declaration",
    code: "namespace Pets; model Session<T> { @secret token: T; user: string; }",
    expected: [],
  },
  {
    name: "@secret on a model is skipped",
    code: "namespace Pets; @secret model Cat { name: string; }",
    expected: ["unsupported-decorator"],
  },
  {
    name: "@secret on an operation parameter is skipped",
    code: "namespace Pets; interface A { op f(@secret x: string): string; }",
    expected: ["unsupported-decorator"],
  },
  {
    name: "@summary on a model, a property and an operation",
    code: 'namespace Pets; @summary("A cat.") model Cat { @summary("The name.") name: string; } interface A { @summary("Gets.") op f(): string; }',
    expected: [],
  },
  {
    name: "@returnsDoc and @errorsDoc on an operation",
    code: 'namespace Pets; interface A { @returnsDoc("Ok.") @errorsDoc("Bad.") op f(): string; }',
    expected: [],
  },
  {
    name: "@returnsDoc on a model is rejected by the compiler, which stops the emitter",
    code: 'namespace Pets; @returnsDoc("Ok.") model Cat { name: string; }',
    expected: ["decorator-wrong-target"],
  },
  {
    name: "@example on a model, a property and an enum",
    code: 'namespace Pets; @example(#{name: "Fluffy", lives: 9}) model Cat { name: string; @example(9) lives: uint8; } @example(Colour.red) enum Colour { red }',
    expected: [],
  },
  {
    name: "@example on a template declaration is skipped, since its decorators never run",
    code: 'namespace Pets; @example(#{name: "Fluffy", token: "x", items: #[]}) model Page<T> { name: string; token: T; items: T[]; }',
    expected: ["unsupported-decorator"],
  },
  {
    name: "a namespace named builtins, which the output reserves for its bound checks",
    code: "namespace Builtins; model Cat { @minValue(1) lives: uint8; }",
    expected: ["invalid-python-name"],
  },
  {
    name: "@python_name on a scalar names its new type",
    code: 'namespace Pets; @python_name("Id") scalar id extends string; model Cat { id: id; }',
    expected: [],
  },
  {
    name: "@python_name on a scalar with no extends names its new type",
    code: 'namespace Pets; @python_name("Ident") scalar Id;',
    expected: [],
  },
  {
    name: "@python_name on a namespace, which has no Python name to set",
    code: 'namespace Pets; @python_name("Inner") namespace Dogs { model Dog {} }',
    expected: ["unsupported-decorator"],
  },
  {
    name: "@python_name on a namespace, which has no Python name to set",
    code: '@python_name("Animal") namespace Pets { model Cat { name: string; } }',
    expected: ["unsupported-decorator"],
  },
  {
    name: "an enum that spreads another enum",
    code: "namespace Pets; enum A { x, y } enum B { ...A, z }",
    expected: [],
  },
  {
    name: "an interface with extends",
    code: "namespace Pets; interface A { op a(): string; } interface B extends A {}",
    expected: [],
  },
  {
    name: "an interface method named like an inherited one with another TypeSpec name",
    code: 'namespace Pets; interface A { op a(): string; } interface B extends A { @python_name("a") op b(): string; }',
    expected: ["name-clash"],
  },
  {
    name: "an operation copied with is, from a top-level operation and from another interface",
    code: "namespace Pets; op Read<T>(id: string): T; interface A { op x(): void; } interface B { r is Read<string>; x is A.x; }",
    expected: [],
  },
  {
    name: "a top-level operation that no interface copies",
    code: "namespace Pets; op Read<T>(id: string): T;",
    expected: ["unsupported-declaration"],
  },
  {
    name: "a templated operation that is never instantiated",
    code: "namespace Pets; interface A { op f<T>(x: T): T; }",
    expected: ["uninstantiated-operation"],
  },
  {
    name: "an interface operation with a parameter named self",
    code: "namespace Pets; interface A { op f(self: string): string; }",
    expected: ["invalid-python-name"],
  },
  {
    name: "a decorator with no Python meaning on an interface operation parameter",
    code: "namespace Pets; interface A { op f(@minValue(1) x: int32): string; }",
    expected: ["unsupported-decorator"],
  },
  {
    name: "@doc and @python_name on an interface operation parameter",
    code: 'namespace Pets; interface A { op f(@doc("The id.") @python_name("ident") id: string): string; }',
    expected: [],
  },
  {
    name: "a scalar that extends another, also in a default",
    code: 'namespace Pets; scalar Id extends string; scalar Tag extends Id; model Cat { id: Id = "a"; tag?: Tag | null = "b"; tags: Tag[] = #["c"]; }',
    expected: [],
  },
  {
    name: "a scalar with no extends",
    code: "namespace Pets; scalar Id;",
    expected: [],
  },
  {
    name: "a templated scalar",
    code: "namespace Pets; scalar Id<T> extends string;",
    expected: ["unsupported-declaration"],
  },
  {
    name: "a scalar that extends boolean, directly or through another scalar, is an alias",
    code: "namespace Pets; scalar Flag extends boolean; scalar On extends Flag; model Cat { a: On = true; }",
    expected: [],
  },
  {
    name: "a scalar that extends an extern scalar",
    code: 'namespace Pets; @extern_python("acme.common.Email") scalar Email extends string; scalar Work extends Email; model Cat { email: Work; }',
    expected: [],
  },
  {
    name: "a scalar that extends a lossy type",
    code: "namespace Pets; scalar Span extends duration;",
    expected: ["lossy-mapping"],
  },
  {
    name: "a scalar with a decorator that has no Python meaning",
    code: "namespace Pets; @minLength(1) scalar Name extends string;",
    expected: ["unsupported-decorator"],
  },
  {
    name: "a scalar and a model with one Python name",
    code: "namespace Pets; scalar id extends string; model Id {}",
    expected: ["name-clash"],
  },
  {
    name: "two models in a namespace with an invalid name are reported once",
    code: "namespace Typing; model Cat { name: string; } model Dog { name: string; }",
    expected: ["invalid-python-name"],
  },
  {
    name: "a generated module that also has generated submodules",
    code: "namespace Pets; model Cat { name: string; } namespace Dogs { model Dog { name: string; } }",
    expected: ["module-conflict"],
  },
  {
    name: "a namespace with generated submodules and no models of its own",
    code: "namespace Pets; namespace Dogs { model Dog { name: string; } }",
    expected: [],
  },
  {
    name: "@extern_python in a module that has a generated submodule",
    code: 'namespace Pets; @extern_python("pets.Cat") model Cat {} namespace Dogs { model Dog { name: string; } }',
    expected: ["invalid-extern-python"],
  },
  {
    name: "@extern_python in a submodule of a generated module",
    code: 'namespace Pets; @extern_python("pets.cats.Cat") model Cat {} model Dog { name: string; }',
    expected: ["invalid-extern-python"],
  },
  {
    name: "two namespaces that import each other",
    code: "namespace A { model X { y: B.Y; } } namespace B { model Y { x: A.X; } }",
    expected: ["module-cycle"],
  },
  {
    name: "@extern_python on a model, with a dotted path",
    code: 'namespace Pets; @extern_python("acme.models.User") model User { name: string; }',
    expected: [],
  },
  {
    name: "@extern_python with no module, only a name",
    code: 'namespace Pets; @extern_python("User") model User {}',
    expected: ["invalid-extern-python"],
  },
  {
    name: "@extern_python with an empty name",
    code: 'namespace Pets; @extern_python("acme.") model User {}',
    expected: ["invalid-extern-python"],
  },
  {
    name: "@extern_python with a segment that is not an identifier",
    code: 'namespace Pets; @extern_python("acme-models.User") model User {}',
    expected: ["invalid-extern-python"],
  },
  {
    name: "@extern_python with a segment that is a keyword",
    code: 'namespace Pets; @extern_python("acme.class.User") model User {}',
    expected: ["invalid-extern-python"],
  },
  {
    name: "@extern_python whose module is also generated by the project",
    code: 'namespace Pets; @extern_python("pets.Cat") model Cat {} model Dog { name: string; }',
    expected: ["invalid-extern-python"],
  },
  {
    name: "@extern_python together with @python_name",
    code: 'namespace Pets; @extern_python("acme.Cat") @python_name("Feline") model Cat {}',
    expected: ["invalid-extern-python"],
  },
  {
    name: "@extern_python on an enum that also has @python_enum",
    code: 'namespace Pets; @extern_python("acme.Colour") @python_enum(Python.EnumBase.StrEnum) enum Colour { red }',
    expected: ["invalid-extern-python"],
  },
  {
    name: "@extern_python on a templated model with an extends constraint is not checked",
    code: 'namespace Pets; @extern_python("acme.Page") model Page<T extends string> { items: T[] }',
    expected: [],
  },
  {
    name: "@extern_python on a scalar",
    code: 'namespace Pets; @extern_python("acme.common.Email") scalar Email; model Cat { email: Email; }',
    expected: [],
  },
  {
    name: "a scalar with no extends is a new type of object",
    code: "namespace Pets; scalar Id; model Cat { id: Id; }",
    expected: [],
  },
  {
    name: "a model with @extern_python whose fields are not checked against a class",
    code: 'namespace Pets; @extern_python("acme.Cat") model Cat { lives: uint8 = 9; }',
    expected: [],
  },
  {
    name: "@python_str naming a property the model does not have",
    code: 'namespace Pets; @python_str("{nope}") model Cat { name: string; }',
    expected: ["invalid-python-str"],
  },
  {
    name: "@python_str naming a @secret property, which str() would log",
    code: 'namespace Pets; @python_str("{token}") model Cat { @secret token: string; }',
    expected: ["invalid-python-str"],
  },
  {
    name: "@python_str with a positional placeholder",
    code: 'namespace Pets; @python_str("{}") model Cat { name: string; }',
    expected: ["invalid-python-str"],
  },
  {
    name: "@python_str with attribute access in a placeholder",
    code: 'namespace Pets; @python_str("{name.upper}") model Cat { name: string; }',
    expected: ["invalid-python-str"],
  },
  {
    name: "@python_str with a brace that is never closed",
    code: 'namespace Pets; @python_str("{name") model Cat { name: string; }',
    expected: ["invalid-python-str"],
  },
  {
    name: "@python_str with a lone closing brace",
    code: 'namespace Pets; @python_str("{name}}") model Cat { name: string; }',
    expected: ["invalid-python-str"],
  },
  {
    name: "@python_str with doubled braces and a valid placeholder",
    code: 'namespace Pets; @python_str("{{{name}}}") model Cat { name: string; }',
    expected: [],
  },
  {
    name: "@python_str naming a property inherited from an @extern_python base",
    code: 'namespace Pets; @extern_python("acme.Base") model Base { name: string; } @python_str("{name}") model Cat extends Base { }',
    expected: ["invalid-python-str"],
  },
  {
    name: "@python_str on an @extern_python model is invalid, as its class is not written",
    code: 'namespace Pets; @python_str("{name}") @extern_python("acme.Cat") model Cat { name: string; }',
    expected: ["invalid-extern-python"],
  },
];

describe("diagnostics", () => {
  for (const c of cases) {
    it(c.name, async () => {
      assert.deepEqual(await codesFor({ "main.tsp": c.code }), c.expected);
    });
  }

  it("writes no files when an error is reported", async () => {
    const [result] = await emitPython().compileAndDiagnose({
      "main.tsp": "namespace Pets; model Dog { `class`: string; } model Cat { name: string; }",
    });
    assert.deepEqual(Object.keys(result.outputs), []);
  });
});

describe("diagnostics under the mutable dataclass default", () => {
  const mutable = { "dataclass-mutability": "mutable" };

  async function codesUnderMutable(code: string): Promise<string[]> {
    const [, diagnostics] = await emitPython(mutable).compileAndDiagnose({ "main.tsp": code });
    return diagnosticCodes(diagnostics);
  }

  it("a model with no setting of its own takes a frozen base, without a diagnostic", async () => {
    const code = `namespace Pets;
@python_dataclass(Python.Mutability.Frozen) model Locked { id: string; }
model Plain extends Locked { extra: string; }`;
    assert.deepEqual(await codesUnderMutable(code), []);
  });

  it("a model that sets mutable under a frozen base is reported", async () => {
    const code = `namespace Pets;
@python_dataclass(Python.Mutability.Frozen) model Locked { id: string; }
@python_dataclass(Python.Mutability.Mutable) model Open extends Locked { extra: string; }`;
    assert.deepEqual(await codesUnderMutable(code), ["invalid-python-dataclass"]);
  });

  it("an error extending a frozen model is reported", async () => {
    const code = `namespace Pets;
@python_dataclass(Python.Mutability.Frozen) model Locked { id: string; }
@error model Failure extends Locked { code: string; }`;
    assert.deepEqual(await codesUnderMutable(code), ["invalid-error-base"]);
  });

  it("an error extending a plain model is allowed, since the plain model takes the default", async () => {
    const code = "namespace Pets; model Plain { name: string; } @error model Failure extends Plain { code: string; }";
    assert.deepEqual(await codesUnderMutable(code), []);
  });

  it("an unknown option value is rejected by the compiler", async () => {
    const [, diagnostics] = await emitPython({ "dataclass-mutability": "sometimes" }).compileAndDiagnose({
      "main.tsp": "namespace Pets; model Dog { name: string; }",
    });
    assert.ok(diagnostics.length > 0, "expected a diagnostic for an unknown option value");
  });
});

describe("@python_error", () => {
  it("on a model that is not an error is skipped with a warning", async () => {
    assert.deepEqual(
      await codesFor({
        "main.tsp": "namespace Pets; @python_error(Python.InheritOrder.After) model Plain { name: string; }",
      }),
      ["unsupported-decorator"],
    );
  });

  it("on an error that extends an error is skipped, since only the root's order is used", async () => {
    const code = `namespace Pets;
@error model Root { code: string; }
@python_error(Python.InheritOrder.After) @error model Child extends Root { reason: string; }`;
    assert.deepEqual(await codesFor({ "main.tsp": code }), ["unsupported-decorator"]);
  });

  it("on an @extern_python model is invalid, as its class is not written", async () => {
    const code = 'namespace Pets; @python_error(Python.InheritOrder.After) @extern_python("acme.Cat") model Cat { }';
    assert.deepEqual(await codesFor({ "main.tsp": code }), ["invalid-extern-python"]);
  });
});

describe("the error-inherit-order option", () => {
  it("an unknown value is rejected by the compiler", async () => {
    const [, diagnostics] = await emitPython({ "error-inherit-order": "middle" }).compileAndDiagnose({
      "main.tsp": "namespace Pets; @error model Failure { code: string; }",
    });
    assert.ok(diagnostics.length > 0, "expected a diagnostic for an unknown option value");
  });
});

describe("HTTP clients", () => {
  const http = 'import "@typespec/http"; using Http;';
  const service = '@service @server("https://api.example.com")';
  const httpCases: Array<{ name: string; code: string; expected: string[] }> = [
    {
      name: "a service with no @server has no URL for its client",
      code: `${http} @service namespace Pets; interface Api { @get list(): string; }`,
      expected: ["http-no-server"],
    },
    {
      name: "a @server URL with parameters is not supported",
      code: `${http} @service @server("https://{region}.example.com", "", { region: string }) namespace Pets; interface Api { @get list(): string; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "a client with two @error models cannot decode its errors as one",
      code: `${http} ${service} namespace Pets; @error model A { a: string; } @error model B { b: string; } interface Api { @route("/a") @get a(): string | A; @route("/b") @get b(): string | B; }`,
      expected: ["http-error-models"],
    },
    {
      name: "a @cookie parameter is not supported",
      code: `${http} ${service} namespace Pets; interface Api { @get list(@cookie session: string): string; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "an operation that is not supported does not count its @error model",
      code: `${http} ${service} namespace Pets; @error model A { a: string; } @error model B { b: string; } interface Api { @route("/a") @get a(): string | A; @route("/b") @get b(@cookie session: string): string | B; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "an array encoding is not supported",
      code: `${http} ${service} namespace Pets; model Pet { @encode(ArrayEncoding.commaDelimited) tags: string[]; } interface Api { @get list(): Pet; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "an encoded scalar in a record is out of the encoding's reach",
      code: `${http} ${service} namespace Pets; @encode(DateTimeKnownEncoding.unixTimestamp, int64) scalar Seconds extends utcDateTime; model Pet { seen: Record<Seconds>; } interface Api { @get list(): Pet; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "a union of two encodings has no one encoding",
      code: `${http} ${service} namespace Pets; @encode(DateTimeKnownEncoding.unixTimestamp, int64) scalar Seconds extends utcDateTime; model Pet { seen: Seconds | utcDateTime; } interface Api { @get list(): Pet; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "response bodies with different encodings have no one encoding",
      code: `${http} ${service} namespace Pets; @encode(DateTimeKnownEncoding.unixTimestamp, int64) scalar Seconds extends utcDateTime; interface Api { @get now(): { @statusCode _: 200; @body body: Seconds } | { @statusCode _: 201; @body body: string }; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "an @encode on a property, a parameter and a scalar is mapped",
      code: `${http} ${service} namespace Pets; @encode(DateTimeKnownEncoding.unixTimestamp, int64) scalar Seconds extends utcDateTime; model Pet { @encode(string) weight: float64; born: Seconds; } interface Api { @get list(@query @encode(string) limit?: int32): Pet; }`,
      expected: [],
    },
    {
      name: "a @flatten model as a query parameter, alone and in a union, is mapped",
      code: `${http} ${service} namespace Pets; @flatten model Interval<T> { gte?: T; lt?: T; } interface Api { @get list(@query date?: plainDate[] | Interval<plainDate>, @query age?: Interval<int64> | null): string; }`,
      expected: [],
    },
    {
      name: "a @flatten model inside an array has no one name to take",
      code: `${http} ${service} namespace Pets; @flatten model Interval<T> { gte?: T; lt?: T; } interface Api { @get list(@query date?: Interval<plainDate>[]): string; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "two @flatten models in a union have no one separator",
      code: `${http} ${service} namespace Pets; @flatten model Interval<T> { gte?: T; lt?: T; } @flatten(":") model Range { start?: string; } interface Api { @get list(@query date?: Interval<plainDate> | Range): string; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "an exploded query parameter is not flattened",
      code: `${http} ${service} namespace Pets; @flatten model Interval<T> { gte?: T; lt?: T; } interface Api { @get list(@query(#{ explode: true }) date?: Interval<plainDate>): string; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "an @encode on a flattened parameter has no value to encode",
      code: `${http} ${service} namespace Pets; @flatten model Interval<T> { gte?: T; lt?: T; } interface Api { @get list(@query @encode(string) age?: int32 | Interval<int32>): string; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "a @flatten model is not a header",
      code: `${http} ${service} namespace Pets; @flatten model Interval<T> { gte?: T; lt?: T; } interface Api { @get list(@header date?: Interval<plainDate>): string; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "a @flatten model is not a path parameter",
      code: `${http} ${service} namespace Pets; @flatten model Interval<T> { gte?: T; lt?: T; } interface Api { @get @route("/{date}") list(@path date: Interval<plainDate>): string; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "a field of a @flatten model that is a model is not text",
      code: `${http} ${service} namespace Pets; model Inner { name: string; } @flatten model Filter { inner?: Inner; name?: string; } interface Api { @get list(@query filter?: Filter): string; }`,
      expected: ["invalid-flatten"],
    },
    {
      name: "a field of a @flatten model that is a @header is not a query parameter",
      code: `${http} ${service} namespace Pets; @flatten model Filter { @header trace?: string; } interface Api { @get list(@query filter?: Filter): string; }`,
      expected: ["invalid-flatten"],
    },
    {
      name: "an empty separator is reported on the model, used or not",
      code: `${http} ${service} namespace Pets; @flatten("") model Filter { name?: string; } interface Api { @get list(): string; }`,
      expected: ["invalid-flatten"],
    },
    {
      name: "a flattened field named as another query parameter",
      code: `${http} ${service} namespace Pets; @flatten model Interval<T> { gte?: T; lt?: T; } interface Api { @get list(@query date?: Interval<plainDate>, @query("date.gte") date_gte?: plainDate): string; }`,
      expected: ["invalid-flatten"],
    },
    {
      name: "a @flatten model in a body is nested JSON",
      code: `${http} ${service} namespace Pets; @flatten model Interval<T> { gte?: T; lt?: T; } model Pet { born?: Interval<plainDate>; } interface Api { @post add(@body pet: Pet): Interval<plainDate>; }`,
      expected: [],
    },
    {
      name: "a multipart body is not supported",
      code: `${http} ${service} namespace Pets; interface Api { @post upload(@header contentType: "multipart/form-data", @multipartBody body: { name: HttpPart<string> }): void; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "an operation named after a method of the base class",
      code: `${http} ${service} namespace Pets; interface Api { @get call(): string; }`,
      expected: ["invalid-python-name"],
    },
    {
      name: "an operation named after the client's URL field",
      code: `${http} ${service} namespace Pets; interface PetsClient { @get pets_url(): string; }`,
      expected: ["invalid-python-name"],
    },
    {
      name: "an operation named after the send hook",
      code: `${http} ${service} namespace Pets; interface Api { @get send(): string; }`,
      expected: ["invalid-python-name"],
    },
    {
      name: "an operation named after a method of httpx.AsyncClient",
      code: `${http} ${service} namespace Pets; interface Api { @get get(): string; }`,
      expected: ["invalid-python-name"],
    },
    {
      name: "an operation named after an httpx.AsyncClient property",
      code: `${http} ${service} namespace Pets; interface Api { @get base_url(): string; }`,
      expected: ["invalid-python-name"],
    },
    {
      name: "an operation named after the auth_for hook",
      code: `${http} ${service} namespace Pets; interface Api { @get auth_for(): string; }`,
      expected: ["invalid-python-name"],
    },
    {
      name: "an operation with two @useAuth alternatives is not supported",
      code: `${http} ${service} namespace Pets; interface Api { @get @useAuth(BasicAuth | BearerAuth) list(): string; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "an operation whose @useAuth is optional is not supported",
      code: `${http} ${service} namespace Pets; interface Api { @get @useAuth(BearerAuth | NoAuth) list(): string; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "an operation with two @useAuth schemes used together is not supported",
      code: `${http} ${service} namespace Pets; interface Api { @get @useAuth([BasicAuth, BearerAuth]) list(): string; }`,
      expected: ["unsupported-feature"],
    },
    {
      name: "@encodedName outside an HTTP program has no meaning",
      code: 'namespace Pets; model Pet { @encodedName("application/json", "petName") name: string; }',
      expected: ["unsupported-decorator"],
    },
    {
      name: "an authentication scheme model has no class",
      code: `${http} ${service} namespace Pets; model KeyAuth is ApiKeyAuth<ApiKeyLocation.header, "x-key">; @useAuth(KeyAuth) interface Api { @get list(): string; }`,
      expected: [],
    },
    {
      name: "an interface of a service that does not import @typespec/http stays a protocol",
      code: "@service namespace Pets; interface Api { list(): string; }",
      expected: [],
    },
    {
      name: "an @opExample of a client operation is a test",
      code: `${http} ${service} namespace Pets; model Pet { name: string; } interface Api { @opExample(#{ parameters: #{ id: "a" }, returnType: #{ name: "Rex" } }) @get @route("/{id}") get_pet(@path id: string): Pet; }`,
      expected: [],
    },
    {
      name: "an @opExample that leaves out a required parameter is skipped",
      code: `${http} ${service} namespace Pets; model Pet { name: string; } interface Api { @opExample(#{ returnType: #{ name: "Rex" } }) @get @route("/{id}") get_pet(@path id: string): Pet; }`,
      expected: ["unsupported-decorator"],
    },
    {
      name: "an @opExample whose return value is the @error model is skipped",
      code: `${http} ${service} namespace Pets; model Pet { name: string; } @error model Oops { message: string; } interface Api { @opExample(#{ returnType: #{ message: "no" } }) @get list(): Pet | Oops; }`,
      expected: ["unsupported-decorator"],
    },
    {
      name: "an @opExample of a response with a status code and a body is skipped",
      code: `${http} ${service} namespace Pets; model Pet { name: string; } interface Api { @opExample(#{ returnType: #{ _: 200, body: #{ name: "Rex" } } }) @get list(): { @statusCode _: 200; @body body: Pet }; }`,
      expected: ["unsupported-decorator"],
    },
    {
      name: "an @opExample with a date, which has no Python form, is skipped",
      code: `${http} ${service} namespace Pets; model Pet { born: utcDateTime; } interface Api { @opExample(#{ returnType: #{ born: utcDateTime.fromISO("2026-12-01T00:00:00Z") } }) @get list(): Pet; }`,
      expected: ["unsupported-decorator"],
    },
    {
      name: "an @opExample with an object typed by a union is skipped",
      code: `${http} ${service} namespace Pets; model Cat { name: string; } model Dog { name: string; } model Home { pet: Cat | Dog; } interface Api { @opExample(#{ returnType: #{ pet: #{ name: "Rex" } } }) @get list(): Home; }`,
      expected: ["unsupported-decorator"],
    },
    {
      name: "an @opExample on an interface that is not a client has no test",
      code: '@service namespace Pets; interface Api { @opExample(#{ returnType: "Rex" }) list(): string; }',
      expected: ["unsupported-decorator"],
    },
    {
      name: "a test module that is also a generated module",
      code: `${http} ${service} namespace Pets { model Pet { name: string; } interface Api { @opExample(#{ returnType: #{ name: "Rex" } }) @get list(): Pet; } } namespace Test_Pets { model Tag { name: string; } }`,
      expected: ["test-module-conflict"],
    },
    {
      name: "a test module that is also a package of generated modules",
      code: `${http} ${service} namespace Pets { model Pet { name: string; } interface Api { @opExample(#{ returnType: #{ name: "Rex" } }) @get list(): Pet; } } namespace Test_Pets.Tags { model Tag { name: string; } }`,
      expected: ["test-module-conflict"],
    },
    {
      name: "a module named like a test module without any @opExample",
      code: `${http} ${service} namespace Pets { model Pet { name: string; } interface Api { @get list(): Pet; } } namespace Test_Pets { model Tag { name: string; } }`,
      expected: [],
    },
    {
      name: "@extern_python in a test module",
      code: `${http} ${service} namespace Pets; @extern_python("test_pets.Tag") model Tag {} model Pet { name: string; } interface Api { @opExample(#{ returnType: #{ name: "Rex" } }) @get list(): Pet; }`,
      expected: ["invalid-extern-python"],
    },
  ];
  it("names a client's URL field from its class name, and never httpx's base_url", () => {
    assert.equal(urlFieldName("AsyncDataClient"), "data_url");
    assert.equal(urlFieldName("DataApi"), "data_url");
    assert.equal(urlFieldName("Api"), "service_url");
    assert.equal(urlFieldName("AsyncClient"), "service_url");
  });
  for (const c of httpCases) {
    it(c.name, async () => {
      assert.deepEqual(await codesFor({ "main.tsp": c.code }), c.expected);
    });
  }

  it("a program that does not import the library has no runtime declarations for a client", async () => {
    const [, diagnostics] = await emitPythonUnimported().compileAndDiagnose({
      "main.tsp": `${http} ${service} namespace Pets; interface Api { @get list(): string; }`,
    });
    assert.deepEqual(diagnosticCodes(diagnostics), ["http-no-runtime"]);
  });

  it("an @encode has no meaning in a program without @typespec/http", async () => {
    const code = "namespace Pets; model Pet { @encode(string) weight: float64; }";
    assert.deepEqual(await codesFor({ "main.tsp": code }), ["unsupported-decorator"]);
  });

  it("a @flatten has no meaning in a program without @typespec/http", async () => {
    const code = "namespace Pets; @flatten model Filter { name?: string; }";
    assert.deepEqual(await codesFor({ "main.tsp": code }), ["unsupported-decorator"]);
  });

  it("an interface outside an HTTP service is a protocol", async () => {
    const [result] = await emitPython().compileAndDiagnose({
      "main.tsp": "@service namespace Pets; interface Api { list(): string; }",
    });
    assert.match(result.outputs["pets.py"], /class Api\(typing\.Protocol\):/);
  });
});
