# Plan: inline union expressions

Status: implemented. The decisions were taken as recommended. The behaviour is documented in [union-expressions.md](union-expressions.md), and the verification below was run.

Baseline on `main` (41eb2d3), inside `nix develop`: `npm run build`, `npm test` (161 tests) and `npm run test:py` all pass.

## Goal

A union written inline, such as `pet: Dog | Cat`, `id: string | int32`, `mood: "happy" | int32` or `alias Pet = Dog | Cat`, maps to a Python union instead of failing with `unsupported-type`. Literal members still merge into one `typing.Literal`, as they do today.

## Current behaviour

Probed with the emitter's test tester:

| Input | Today |
| --- | --- |
| `model Owner { pet: Dog \| Cat; }` | error `unsupported-type` |
| `model Cat { p: "a" \| int32; }` | error `unsupported-type` |
| `model Owner { w: 1.5 \| string; }` | error `unsupported-type` |
| `alias A = "a" \| int32;` | warning `unsupported-declaration`, skipped |
| `alias A = Dog \| Cat;` | warning `unsupported-declaration`, skipped |
| `model Owner { pet: Dog \| null; }` | no diagnostic, `Dog \| None` |

Why:

- `unionType` in `src/collect/type-expr.ts:232` handles a named union, then `T | null` (`nullableInner`, line 226), then a union of only literals (`literalUnionParts`, line 275). Any other union expression reports `unsupported-type` at line 244.
- `convertAlias` in `src/collect/alias.ts:81-89` refuses every union expression that is not one of those two cases.

Not affected:

- Named `union` declarations (`src/collect/union.ts`). A named variant's value already goes through `toPyType`, so `Square: string | int32` starts working with no change in `union.ts`.
- Unnamed variants of a named union stay `unsupported-feature`, as the existing test at `test/diagnostics.test.ts:143` expects.

## Proposed mapping

- A union expression is the union of its members' Python types, in TypeSpec order: `Dog | Cat` gives `Dog | Cat`, and `string | int32` gives `str | int`.
- `null` is `None`. `T | null` needs no special path, since it gives the same result.
- Literal members merge into one `Literal`, placed where the first literal is. This is the rule `unionOf` already has.
- Identical members collapse: `int32 | int64` gives `int` (Decision 1).
- A member with no mapping fails the union, as now. The diagnostic names that member (Decision 2).
- It works anywhere a type is used: a field, an optional field, a type argument, a named union's variant value, an operation parameter or return type, an array or record element, and an alias target.

Expected output for a sample:

```typespec
namespace Pets;

model Dog {}
model Cat {}

model Owner {
  pet: Dog | Cat;
  id?: string | int32;
  mood: "happy" | "sad" | int32;
}

alias Pet = Dog | Cat;
```

```python
class Owner:
    pet: Dog | Cat
    id: str | int | None = None
    mood: typing.Literal["happy", "sad"] | int


type Pet = Dog | Cat
```

(The dataclass decorator and the imports are omitted here.)

## Changes

1. **`src/collect/type-expr.ts`**
   - `unionType`: convert each member with `toPyType` and return `unionOf(items)`. The `nullableInner` and `literalUnionType` branches become special cases of this, so they go. Keep the `nullableInner` and `literalUnionParts` exports, since `constraints.ts` and `union.ts` use them.
   - `unionOf`: drop identical members. Compare with a structural key, such as `JSON.stringify` of the `PyType`, not with rendered text. Literal merging stays as it is.
   - An object-literal member gets its own message (Decision 2). The `unsupported-type` format takes `type`, so no change to `lib.ts` is needed.
2. **`src/collect/alias.ts`**: remove the union-expression refusal at lines 81-89. Keep the templated-alias and object-type refusals. The target then goes through `toPyType`.
3. **`src/collect/union.ts`**: no change expected. The named-union fixture must stay byte-identical.
4. **`src/render/type.ts`**: no change. A union already renders as `A | B`.

No new diagnostic codes are needed.

## Tests

- `test/diagnostics.test.ts`: the two cases at lines 132-141 expect an error and a warning for the union of a literal and a scalar. Both become `[]`. Add cases for:
  - a union of two models, as a field;
  - an alias of a union of two models, which becomes `[]`;
  - a union with an object-literal member, which gives `unsupported-type`;
  - a union with a fractional literal, which gives `unsupported-type`.
- New golden fixture `test/fixtures/inline-unions/`. It covers:
  - a field, an optional field, and literal and scalar members merged;
  - an enum member mixed with a literal;
  - a template argument, `Page<Dog | Cat>`;
  - a named union variant whose value is a union;
  - an operation parameter and return type;
  - an array element, `(Dog | Cat)[]`;
  - a lossy scalar inside a union, which gives a docstring note;
  - `int32 | int64`, which collapses to `int`;
  - an `@error` model that extends a template instance with a union argument. This is a base-class expression, so Python evaluates it on import, and `scripts/import_all.py` checks it.
- Read the generated `expected/` output by hand before accepting it.

## Documentation

- New `design/union-expressions.md`, in the same shape as `design/literal-types.md`: rules, example, diagnostics.
- `design/INDEX.md`: link the new doc from the union line.
- `design/literal-types.md`: delete the "still not supported" rule at line 15, and the two diagnostics at lines 82-83. Line 84 stays, since it concerns named unions.
- `design/structural-mapping/declarations.md`: the alias section at line 122 no longer says an alias of a union expression is not supported.
- `README.md`: the `unsupported-type` entry (line 102) and the `unsupported-declaration` entry (line 111) no longer list a union expression.

## Phases

1. Collector change and the diagnostic test updates. `npm test` should fail only on the two flipped expectations until they are updated.
2. Golden fixture, reviewed by hand, then `npm run test:py`.
3. Documentation.
4. `npm run check` in `nix develop`: build, all tests, all Python checks.

## Decisions

1. **Identical members collapse** (`int32 | int64` gives `int`, not `int | int`). Recommended.
2. **An object-literal member stays unsupported.** A generated class needs a name, and choosing one is a separate design. Its message should say so. Without a change it would fall back to `describe()` in `type-expr.ts:100`, which names an anonymous model `model`. Recommended.
3. **An alias of a union expression with an unsupported member becomes an error, not a warning.** Today the alias is skipped with `unsupported-declaration`. After the change the member goes through `toPyType`, which reports `unsupported-type` as an error, which is what an alias of a tuple already does. Recommended, for consistency. The alternative keeps the warning, by checking every member before converting.
4. **Redundant members are kept.** `"a" | string` gives `Literal["a"] | str`. The output says what the TypeSpec says. Recommended.

## Non-goals

- Runtime dispatch or serialization of a union. A union is an annotation only, and a union of models has no tag.
- Object-literal and tuple members inside a union expression (Decision 2 and the existing tuple rule).
- Bounds such as `@minValue` on a union-typed property. These stay `unsupported-decorator`, since `innerOf` looks through only `T | null`.
- Wrapping long annotations. `literal-types.md` already says output is not wrapped at 88 columns, and the same applies here.

## Risks

- **Base classes run at import.** `@error model X extends Problem<Dog | Cat>` becomes `class X(Problem[Dog | Cat])`. Dependency ordering already places `Dog` and `Cat` first, because `declaredType` records each one. `import_all.py` catches a mistake.
- **Line length.** A long union annotation can exceed 88 columns, and then `ruff format --check` fails for the generated code. The fixture must keep its lines short, and the docs must say that output is not wrapped.
- **Module cycles.** A union that names a model in another module adds an import. The existing `module-cycle` check covers it.

## Verification

- All 161 existing tests pass, except the two flipped expectations.
- Every golden fixture except `inline-unions` is byte-identical.
- Re-running the six inputs in the Current behaviour table: the two field unions and the two alias unions give no diagnostic (the aliases were warnings before); the fractional literal stays an `unsupported-type` error; `Dog | null` is unchanged.
- `npm run check` passes inside `nix develop`.
