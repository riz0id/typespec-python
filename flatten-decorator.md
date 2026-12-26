# Plan: `@flatten`, query parameters written from a model's fields

## Context

Some HTTP APIs spell a structured filter as several query parameters that share a prefix. Nasdaq Data Link, for example, writes a date range as `date.gte=2026-12-01&date.lt=2027-01-01`. Today a spec can only declare each of these as its own parameter:

```typespec
@query("date.gte")
date_gte?: plainDate,

@query("date.lt")
date_lt?: plainDate,
```

So the generated method takes `date_gt`, `date_gte`, `date_lt` and `date_lte` for every column. In `rtat-api` that is 16 parameters for four columns. A model of the bounds would be more ergonomic, but nothing expresses one:

- A model-typed `@query` parameter is placed as one query value today (`collect/http.ts` `placementOf`), so the runtime writes `str(dataclass)`.
- `@typespec/http`'s styles don't give the dotted form: `explode` gives `gte=…` and deepObject gives `date[gte]=…`.

`@flatten` declares that a model, used as a query parameter, is written as one query parameter per field, named `<parameter><separator><field>`:

```typespec
@flatten
model Interval<T> {
  gt?: T;
  gte?: T;
  lt?: T;
  lte?: T;
}

op get_rows(
  @query
  date?: plainDate[] | Interval<plainDate>,
): Rows;
```

```python
await client.get_rows(date=Interval(gte=datetime.date(2026, 12, 1), lt=datetime.date(2027, 1, 1)))
# GET /rows?date.gte=2026-12-01&date.lt=2027-01-01
await client.get_rows(date=[datetime.date(2026, 12, 11)])
# GET /rows?date=2026-12-11
```

The intended outcome is that rtat-api replaces its 16 bound parameters with four `Interval` unions. That change is a follow-up in the finance repo, after a pin bump.

## Design

### The decorator

In `lib/main.tsp`:

```typespec
/**
 * Writes a model, when it is the value of a query parameter, as one query parameter per non-null field, named the
 * parameter's name, then `separator`, then the field's name, as in `date.gte`. `separator` defaults to `"."`. Each
 * field is written as a query parameter of its own type would be, so a list is comma-joined. Elsewhere, such as in a
 * JSON body or a response, the model is written as usual.
 */
extern dec flatten(target: Model, separator?: valueof string);
```

- **Target:** the decorator goes on the model, not the parameter, so one declaration such as `Interval<T>` serves every column.
- **Field names:** a field's wire name is its `@encodedName("application/json", …)` if it has one, and otherwise its TypeSpec name. The `json` metadata the runtime already reads covers this. The Python field name never reaches the wire.
- **Separator:** it is a plain string, with no template language, and the empty string is rejected. A deepObject style (`date[gte]`) is out of scope. It would need a prefix and a suffix, and can be added later as a second argument without breaking `@flatten(".")`.

### Reading it

In `src/decorators.ts`:

- Add `$flatten`, which stores the separator under a new state key, `flatten`, declared in `src/lib.ts`.
- Add `getFlatten(program, model): string | undefined`. It returns the separator, with `"."` for a bare `@flatten`, or `undefined`.
- Template declarations need care. Their decorators never run, and neither do an instance's (see `isErrorDeclaration`). So the reader falls back to the syntax, as `ownString` does: `hasOwnModelDecorator(target, "flatten")`, then `stringDecoratorArg(declaration, "flatten")`, defaulting to `"."`.
- Export `getFlatten` from the root, next to the other readers.

### Collecting

In `src/collect/http.ts` `placementOf`, the `"query"` case is where this applies.

1. **Find the flattened model.** Look for it in the parameter's type: the type itself, or one member of a union, ignoring `null`. Instances count, through `getFlatten`.
2. **Place it.** If one is found, the placement is `{ location: "QUERY_FLATTEN", wireName: param.name, separator }`.
3. **Report the cases that don't fit:**
   - **`unsupported-feature`** for:
     - a flattened model inside an array or record;
     - two flattened models in one union;
     - `@query(#{ explode: true })` on a flattened parameter;
     - an `@encode` on the parameter itself. Its fields carry their own encodings.
   - **`invalid-flatten`**, a new error in `src/lib.ts`:
     - a field whose type is not text-like: it must be a scalar, an enum, a literal, or an array of those, and a nested model, a record or a union with a model member does not qualify;
     - an empty separator;
     - a model with an indexer (`...Record<T>`). Its keys aren't known, but the runtime could write them, so it may become supported later.
   - **`name-clash`**, when a flattened name equals another query parameter's wire name in the same operation, such as `date: Interval` beside `@query("date.gte") date_gte`. The collector knows every field name of the instance, so this check is static.
4. **Other locations.** On `@path`, `@header` and `@cookie`, a flattened model type is reported as `unsupported-feature`. It is not silently written whole.
5. **Without `@typespec/http`.** In a plain-model program, `@flatten` is skipped with `unsupported-decorator`, as `@encodedName` is.
6. **Implicit body or `@body`.** In a body, the model is not flattened. Its JSON stays nested. This needs no diagnostic, because the decorator's doc says it applies to query parameters only.

### IR and rendering

- **`src/ir.ts`:**
  - Add `"QUERY_FLATTEN"` to `PyLocation`.
  - Add `separator?: string` to the client method's `wire` entry type, which is set only for `QUERY_FLATTEN`.
  - Update the doc comment at `ir.ts:233`.
- **`isDefaultPlacement`:** a flattened placement is never the default, so it always gets a `wire` entry.
- **The client renderer** (`src/render/`, the function that writes `wire` entries) writes a flattened entry as a 4-tuple, with `None` for the encoding:

  ```python
  "date": (typespec_python.http.Location.QUERY_FLATTEN, "date", None, "."),
  ```

  Other entries keep their 2- or 3-tuple form, so all existing goldens stay byte-identical.
- **The method's type:** the parameter is the union, as usual, such as `list[datetime.date] | Interval[datetime.date] | None`. The dataclass is the normal generated generic dataclass, with nothing new.

### Runtime (`python/typespec_python/http.py`)

- **`Location`:** add `QUERY_FLATTEN = "query."` and document it: "a model whose fields are each a query parameter named `<name><separator><field>`; any other value is a plain `query`".
- **`Wire`:** widen it to `Mapping[str, tuple[Location, str] | tuple[Location, str, str] | tuple[Location, str, str | None, str]]`. The fourth element is the separator.
- **`place`:** return the separator as a fourth value (`None` when absent), and update its three callers.
- **`call`:** add a `QUERY_FLATTEN` case:

  ```python
  case Location.QUERY_FLATTEN if dataclasses.is_dataclass(value) and not isinstance(value, type):
      for f in dataclasses.fields(value):
          item = getattr(value, f.name)
          if item is not None:
              params.append(
                  (f"{wire_name}{separator}{f.metadata.get('json', f.name)}", text(item, f.metadata.get("encode")))
              )
  case Location.QUERY_FLATTEN:
      params.append((wire_name, text(value, encode)))
  ```

  - `text` already comma-joins lists and handles dates, enums and booleans, and each field's `encode` metadata applies.
  - A field marked `header` is not special here, because the collector's field check rules out header-only models.
- **`__all__`:** no change, since `Location` is already exported.

## Tests

1. **Golden fixture `test/fixtures/http-flatten/`.** `main.tsp` has:
   - a generic `@flatten model Interval<T>`;
   - a `@flatten(":")` model with an `@encodedName` field and an `@encode(string)` field;
   - an operation with `@query date?: plainDate[] | Interval<plainDate>`, `@query score?: Interval<int32>` and the custom-separator model.

   `expected/` holds the module, with the 4-tuple `wire` entries.
2. **`test/diagnostics.test.ts`:** one case for each diagnostic in "Collecting" step 3:
   - a nested-model field;
   - an empty separator;
   - two flattened models in a union;
   - `explode: true`;
   - a flattened `@header`;
   - a clash with `@query("date.gte")`;
   - `@flatten` without `@typespec/http`, which should give `unsupported-decorator`.
3. **`test/generate.test.ts`:** `getFlatten` on:
   - a template declaration;
   - an instance (`Interval<plainDate>`);
   - a bare `@flatten`, which should give `"."`;
   - a model without the decorator, which should give `undefined`.
4. **`python/tests/test_http.py`:**
   - **Bounds:** an `Interval(gte=…, lt=…)` writes `date.gte` and `date.lt` in field order, and skips `None` fields.
   - **Plain values:** a list value under `QUERY_FLATTEN` writes `date=a,b`.
   - **Field metadata:** a field's `json` name and `encode` metadata are honoured.
   - **Separator:** a custom separator is used.
   - **Unchanged locations:** the 2- and 3-tuple `Wire` entries still work.
5. **`npm run test:py`:** this type-checks and imports the new golden module with ty and ruff.

## Docs

- **`README.md`:**
  - Under "HTTP clients", add a **Flattened query parameters** bullet with the `Interval` example and the wire result.
  - Under "Decorators", add a paragraph on `@flatten`.
  - Under "Diagnostics", add `invalid-flatten` and the new `unsupported-feature` cases.
  - Add `getFlatten` to the list of readers.

## Verification

1. **First, check `@typespec/http`.** In the new fixture, confirm that `@typespec/http` 1.19 accepts a model and a `T[] | Model` union as a `@query` type without a diagnostic. Its decorators show no such check, but this must be confirmed before anything else is built on it. If it does reject them, the decorator instead marks a parameter that is not `@query`, and the collector places it itself.
2. **Build and test:** run `nix develop --command npm run check`, which covers formatting, lint, the build, the unit, golden and diagnostic tests, and the Python checks. Every existing golden must be byte-identical.
3. **Consumer:** in `finance`, bump the pin with the `bump-nix-pin` skill and update `tool.uv.sources` to the new revision. Then change `packages/rtat-api/spec/common.tsp` and `api.tsp` to `Interval<T>` unions and run `nix run .#codegen`. Check the following:
   - no `rtat-api` warnings;
   - polymarket-api's generated code unchanged;
   - the rtat tests, updated to `date=Interval(gte=…)`, pass;
   - one live `get_rows(Table.RTAT10, date=Interval(gte=…, lte=…))` returns rows within the bounds.

Nothing is committed.
