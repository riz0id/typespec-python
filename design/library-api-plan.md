# Plan: reuse typespec-python from other emitters

Status: implemented. Phases 0 to 6 are done, and Verification status lists what was run. The findings below
are as they were when the plan was written, from a read of `src/` (about 2,100 lines) and the compiler's
loader in `node_modules/@typespec/compiler`.

## Principle

Nothing is hidden or blocked. Every module and every export is reachable. Where we think users should
do something differently, the README says so and gives the reason. This plan restricts access only where
the generated output would otherwise be wrong, and so far no such case has been found.

## Goal

A second TypeSpec emitter should be able to `import ... from "typespec-python"` and:

1. get this emitter's Python output in memory, without writing files;
2. reuse the Python IR, the TypeSpec-to-IR collector, the naming rules, the scalar table and the renderer;
3. read the same `@python_name`, `@python_enum` and `@extern_python` annotations this emitter reads.

The generated Python must not change. The golden tests are the contract.

## What is reachable today

The package entry point is `src/index.ts`. It exports seven names:

```ts
export { $lib, type PythonEmitterOptions } from "./lib.js";
export { $extern_python, $python_enum, $python_name } from "./decorators.js";
export { $onEmit } from "./emitter.js";
```

Everything else is defined in `src/`, but the root does not re-export it.

| Capability | Source | Exported from the root today? |
| --- | --- | --- |
| Compiler hooks: `$lib`, `$onEmit`, decorators, `PythonEmitterOptions` | `lib.ts`, `emitter.ts`, `decorators.ts` | yes (but `$onEmit` writes files) |
| Decorator readers: `getPythonName`, `getPythonEnumBase`, `getExternPython` | `decorators.ts:41,55,60` | no |
| IR types: `PyModule`, `PyDecl`, `PyType`, `PyField`, ... | `ir.ts` | no |
| Collector: `collectProgram`, `CollectContext`, `Entry`, `isEmitted` | `collect/index.ts:130`, `collect/context.ts` | no |
| Module assembly: `buildModules`, `modulePath`, `packageInitPaths` | `emitter.ts:15,37,42` | no |
| Analysis: `computeLevels`, `checkModuleCycles`, `checkModuleConflicts`, `checkScopes` | `analyze/*.ts` | no |
| Renderer: `renderModule`, `renderDecl`, `renderType`, `pyString`, `docstring` | `render/*.ts` | no |
| Naming: `isValidName`, `capitalise`, `IMPORTED_STDLIB_MODULES`, `ENUM_BASES`, `EnumBase` | `names.ts` | no |
| Scalar table: `SCALARS`, `ScalarMapping` | `scalars.ts:5,17` | no |
| Type walk: `referencedModules`, `conNodes` | `walk.ts` | no |
| Extern path parser: `parseExternPath` | `extern.ts:14` | no |

Package metadata:

- `package.json` has `"private": true` (line 39). It cannot be published as it is.
- `exports` maps only `"."` (lines 9-16), so deep imports such as `dist/src/collect/context.js` are blocked
  today. The plan opens them (see Phase 4). `files` ships `dist/src` and `lib`.

## Findings

**F1. `$onEmit` fuses generation with file I/O.** `emitter.ts:48` runs collect, checks, `buildModules`
and `emitFile` in one function. A second emitter has no way to get `PyModule[]` or file contents without
writing to disk. This blocks every other use.

**F2. Diagnostics are wired to this library.** `CollectContext.report` calls `$lib.reportDiagnostic`
directly (`collect/context.ts:72`), and its code parameter is typed `keyof typeof $lib.diagnostics`.
Consequences:

- a second emitter that reuses the collector reports `typespec-python/<code>` diagnostics;
- it cannot add codes of its own;
- two messages name the package: "is not supported by typespec-python." (`lib.ts:49`) and "has no
  Python mapping in typespec-python." (`lib.ts:55`).

The compiler's own rule is that diagnostics are prefixed with the library name (`library.js:45`), so
this is expected, not a bug. It is still the biggest obstacle to a second emitter with its own codes.

**F3. The raw decorator readers miss template declarations.** Decorators do not run on template
declarations (the comment at `collect/ast.ts:5-8` says so). The collector handles this by falling back
to the syntax (`collect/naming.ts:11-13`, `explicitString`). The exported readers do not:
`getPythonName` (`decorators.ts:60`) and `getExternPython` (`decorators.ts:55`) return `undefined` for
`@python_name("X") model Page<T>`. A second emitter that calls them would silently use the TypeSpec name.
This is a bug, so the readers get the same syntax fallback.

**F4. The analysis passes import a runtime module that loads the compiler.** `analyze/modules.ts:1` and
`analyze/scopes.ts:1` import `isEmitted` from `collect/context.ts`. That file imports `lib.ts`, which calls
`createTypeSpecLibrary` at load time. The IR, renderer, names, scalars, walk and extern modules have no
runtime compiler import (checked by reading their imports), so only the analysis path needs fixing. Low
priority, since `@typespec/compiler` is a peer dependency anyway.

**F5. The collector depends on compiler internals.** Examples:

- `isInternal` hard-codes `ModifierFlags.Internal = 4` (`collect/ast.ts:69`). The compiler declares
  `ModifierFlags` as a `const enum` (`types.d.ts:2117`), so it cannot be relied on as a runtime import.
  The literal is a reasonable workaround, and a test pins it to the compiler's value.
- The collector reads `templateMapper`, `sourceProperty`, `sourceModels`, `sourceOperation`,
  `sourceInterfaces` and `node.templateParameters`. None of these is documented public API.
- The peer range `^1.19.0` admits every 1.x release. The collector can break when the compiler changes
  these internals. This is documented, not enforced (see Documentation).

**F6. The collector converts only project declarations.** `collect/index.ts` checks `ctx.isProject`
(lines 79, 84, 88). Types from other libraries, such as `@typespec/http`, are not converted and are
reported or treated as builtins. This is fine for "same project, different output". It does not support
"map a library this emitter does not own". See decision D1.

**F7. Smaller points.**

- `$onEmit` writes nothing when `ctx.hasError` is set (`emitter.ts`, the early return before the file
  loop). The new API keeps that rule. `hasError` is set only for error-severity diagnostics
  (`context.ts:70`).
- `PythonEmitterOptions` is empty, and `CollectContext` stores `options` without reading it.
- `SCALARS` is a global mutable table. Mutating it changes output for every user of the package in the same
  process. This is documented, not frozen (see Documentation).

## Proposed API

One public surface: `src/index.ts` re-exports everything the package defines, so every export is reachable
from the root. There are no tiers and no separate internals entry. The root is the recommended import
path, and the README explains why (see Documentation).

- **Compiler hooks (unchanged):** `$lib`, `$onEmit`, `$python_name`, `$python_enum`, `$extern_python`,
  `PythonEmitterOptions`.
- **Generation (new):**

  ```ts
  interface PythonOutput { modules: PyModule[] }
  // undefined when an error was reported, matching $onEmit's "write nothing" rule
  function generatePython(program: Program, options?: PythonEmitterOptions): PythonOutput | undefined;
  // module files and __init__.py files, relative to the output directory
  function outputFiles(output: PythonOutput): { path: string; content: string }[];
  ```

  `$onEmit` becomes `generatePython`, then `emitFile` for each entry of `outputFiles`.
- **IR types:** everything in `ir.ts`.
- **Renderer:** `renderModule`, `renderDecl`, `renderType`, `RenderContext`, `pyString`, `docstring`, `attributeDoc`.
- **Collector and analysis:** `collectProgram`, `CollectContext`, `Entry`, `isEmitted`, `buildModules`,
  `computeLevels`, `checkModuleCycles`, `checkModuleConflicts`, `checkScopes`, `referencedModules`, `conNodes`.
- **Module paths:** `modulePath`, `packageInitPaths`.
- **Decorator readers (fixed):** `getPythonName`, `getPythonEnumBase`, `getExternPython`, each with the
  template-declaration fallback from F3.
- **Naming, scalars, extern:** `isValidName`, `capitalise`, `IMPORTED_STDLIB_MODULES`, `ENUM_BASES`,
  `EnumBase`, `SCALARS`, `ScalarMapping`, `parseExternPath`.

The root must not export two different things under one name. TypeScript reports that as an error when
`export *` is used, so the build catches it.

## Documentation

The README gets an "Using the emitter as a library" section. It states these recommendations, each with
its reason. None of them is enforced.

1. **Start from `generatePython`, not `$onEmit`.** It does no file I/O, so you choose where the output goes.
2. **Read decorators through the readers** (`getPythonName`, `getExternPython`), not through
   `program.stateMap`. The readers handle template declarations, which the raw state does not (F3).
3. **Do not mutate `SCALARS`.** It is shared by every user of the package in the process, so a change
   alters their output too. There is no option for a different mapping yet. Adding one is a separate change.
4. **Call the collector's ordering functions in order.** Call `beginDeclaration` before converting a
   declaration, and `beginMember` before each member. Out of order, the collector records wrong dependency
   edges and notes without reporting an error.
5. **Pin the compiler version if you use the collector or `Entry`.** The collector reads compiler
   internals (F5), and the peer range `^1.19.0` allows any 1.x release.
6. **Import from the root.** Deep paths work, but the file layout is internal and can move between
   releases.
7. **Diagnostics from the collector carry the `typespec-python/` prefix.** That is the compiler's rule for
   a library's diagnostics. Once D2 lands, a second emitter can supply its own sink and its own codes.
8. **Check `program.hasError()` before calling `generatePython`.** The compiler never runs an emitter on a
   program with errors (`program.js`, `reportDiagnostic` sets `continueToNextStage` to false), but
   `generatePython` does not check the program's diagnostics. It also returns `undefined` when the collector
   reports an error, and writes nothing in that case, matching `$onEmit`.

Versioning: the root's exports follow semver from 1.0. Deep paths and the collector and analysis
functions can change in any release. The repo has no changelog yet.

## Phases

Each phase must leave `npm run check` green, and the golden output must stay byte-identical.

**Phase 0: baseline.** Run the project's check (`nix develop --command npm run check`) before any change.
This session did not verify the baseline: `node` was not on the shell PATH, and the attempt to run it was
denied.

**Phase 1: split generation from I/O.**

- New `src/generate.ts`: `generatePython`, `outputFiles`.
- Move `buildModules`, `modulePath` and `packageInitPaths` out of `emitter.ts`. Put them in `generate.ts`
  or a new `src/output.ts`.
- `emitter.ts` keeps `$onEmit` only, as a thin wrapper.
- Acceptance: golden and `test:py` pass unchanged. A failing fixture writes no files.

**Phase 2: injectable diagnostics (depends on D2).**

- Replace the direct `$lib` call in `CollectContext.report` with a sink. The sink receives the code, its
  severity, the target and the format. The collector supplies the severity from its own table, because a
  downstream code is not in that table.
- Default sink: the current `$lib.reportDiagnostic` behaviour.
- `hasError` is still set by the collector from the severity it supplied.
- Acceptance: with the default sink, output and diagnostics are unchanged. With a custom sink, the same
  codes arrive.

**Phase 3: template-aware decorator readers (bug fix).**

- `getPythonName` and `getExternPython` fall back to `stringDecoratorArg(type.node, ...)`, as `naming.ts`
  does. Then `naming.ts` calls the readers, which removes the duplicate logic.
- Acceptance: a test shows `@python_name` on `model Page<T>` is read by the public reader.

**Phase 4: open the surface.**

- Rewrite `src/index.ts` to re-export every module's exports. This is one `export *` per module, and the
  build reports any name collision.
- Change the `exports` map in `package.json`: keep `"."`, and add a `"./*"` pattern that points at
  `./dist/src/*.js` and `./dist/src/*.d.ts`. Deep paths then resolve, as the Documentation section allows.
  Also add a `"./*.js"` pattern with the same targets, so that `typespec-python/collect/context.js`, the form
  TypeScript's NodeNext resolution expects, resolves too. Without it, the `.js` form would map to
  `context.js.js`.
- Do not freeze `SCALARS`. Document it instead (Documentation, item 3).
- Verify first that the compiler ignores non-`$` named exports when it loads a library's JS module. The
  compiler reads `$lib` and `$onEmit` by name (`program.js:411,427`). Now that the root exports more
  names, the decorator-discovery path has to be checked. The golden tests catch a break, but check it
  directly.

**Phase 5: packaging and docs.**

- Remove `"private": true` only if D3 chooses npm publishing.
- Add the README section described under Documentation.
- Run `npm pack --dry-run` and check the file list.

**Phase 6: consumer tests (the real acceptance test).**

- `test/consumer/`: a TypeScript file that imports only from `typespec-python`. `tsc` compiles it as part of
  `npm run build`, which checks the `.d.ts` surface.
- A second consumer file imports one deep path (`typespec-python/collect/context`). It checks that the
  `"./*"` pattern resolves with its types.
- Runtime: for each golden fixture, `renderModule` on the output of `generatePython` equals the file in
  `expected/`.
- Extension: add a `PyDataclass` to a module from `generatePython`, render it, and check the text.
- Contract pin: the `modules` fixture already has `internal model Secret` (`test/fixtures/modules/main.tsp:15`),
  and its golden output shows the `__all__` effect of `ModifierFlags.Internal = 4` (`collect/ast.ts:69`). Keep
  that fixture as the pin. No fixture puts `@python_name` on a template, so Phase 3 needs a new one.
- Out-of-tree smoke test: `npm pack`, install the tarball into a scratch project outside this repo, compile
  a small `.tsp` with `--emit typespec-python`, and call `generatePython` from a second small package. This
  is the only test that proves the package is reusable as a library.

## Decisions needed

Each has a recommended default. Tell me if you want a different one.

- **D1. Scope.** Same-project output only (current behaviour), or also convert declarations from other
  libraries? Recommend same-project only. Add a scope predicate to `collectProgram` when a real consumer
  needs it.
- **D2. Injectable diagnostics (Phase 2).** Do it now, or wait for the first external consumer? Recommend
  doing it before any consumer exists, because it changes the signature of the collector's entry point.
- **D3. Distribution.** Keep `private: true` and consume through a git or `file:` dependency, or publish
  to npm? Recommend the git dependency until the root surface has been stable for a while.

Resolved by the principle above: the subpath shape (one surface, with a `"./*"` pattern), and the
stability question (documented in Versioning, not enforced).

Implementation took the defaults: D1 is unchanged, D2 is implemented (the sink is the third argument of
`generatePython` and of `collectProgram`), and D3 keeps `"private": true`. The README says to install the
package from a git URL or a local path.

## Non-goals

- No change to the generated Python. Golden tests stay byte-identical.
- No new TypeSpec features, decorators or diagnostics.
- No access control. Nothing is made private, frozen or blocked. Where a usage is discouraged, the
  Documentation section says so and gives the reason.
- No configurable naming policy. The root exposes the existing rules. A consumer that wants different
  naming can call the helpers and write its own.
- No change to `lib/main.tsp`, which other emitters import for `Python.EnumBase` and the decorators.

## Verification status

Done: read all of `src/` and the test harness. Confirmed compiler behaviour from
`node_modules/@typespec/compiler`:

- state keys are `Symbol.for("<lib>/<key>")` (`library.js:20`);
- diagnostics are prefixed with the library name (`library.js:45`);
- the compiler reads `$lib` and `$onEmit` by name (`program.js:411,427`).

- the binder binds each exported function whose name starts with `$` as a decorator, and ignores other
  exports (`binder.js:67-133`). The root therefore exports no `$` function beyond the compiler hooks. A test
  checks this.
- enum declarations take no template parameters (`parser.js:912`), so `getPythonEnumBase` needs no syntax
  fallback.

Run in the Nix shell (`nix develop --command ...`):

- Baseline, before any change: `npm run build`, `npm test` (81 pass), `npm run test:py` all passed.
- After the change: `npm run check` passes. That is the build, which includes the consumer typecheck, then
  102 tests, then the Python checks.
- The consumer typecheck resolves `typespec-python`, `typespec-python/collect/context.js` and
  `typespec-python/decorators` to the built `dist/src` declarations. A deliberately bad import in that
  project fails the typecheck, and the probe file was removed.
- Regression: removing the syntax fallback from `getExternPython` and `getPythonName` makes the
  template-reader test fail. The code was restored and the test passes.
- Out of tree: `npm pack` produced a 45 kB tarball, which was installed into a scratch project with
  `@typespec/compiler@^1.19.0`. `tsp compile --emit typespec-python` and a second consumer that calls
  `generatePython` and `outputFiles` produced identical files, `pets/__init__.py`, `pets/cats.py` and
  `pets/dogs.py`.

Not changed: the golden files. `test/render.test.ts` still imports `../src/ir.js` and `../src/render/module.js`
directly, and those relative imports still work.
