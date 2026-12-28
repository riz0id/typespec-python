# typespec-python

A [TypeSpec](https://typespec.io) emitter that generates Python from TypeSpec.

## Building and testing

```sh
nix develop --command npm install       # TypeSpec compiler, TypeScript, Node type definitions
nix develop --command npm run build     # compile src/ and test/ to dist/
nix develop --command npm test          # unit, golden and diagnostic tests
nix develop --command npm run test:py   # ty, ruff, an import and the generated tests of every golden tree; the runtime's tests
nix develop --command npm run check     # format check, lint, build, tests and Python checks, in order
```

- The golden tests compile each fixture in `test/fixtures/<name>/` and compare the emitted files with `expected/` byte for byte. A fixture with a `diagnostics.json` also lists the diagnostic codes it must produce.
- `npm run test:py` checks the HTTP runtime in `python/` and each golden tree as Python: `ty check`, `ruff check`, `ruff format --check`, and an import of every module. A golden tree with a generated test module, such as `http-examples`, also has its tests run, so its client is called. It also runs the runtime's unit tests.

### Formatting and linting

Formatting covers two languages. The scripts run on `src/`, `test/` and the TypeSpec files in `lib/` and `test/`:

```sh
nix develop --command npm run format        # rewrite files in place
nix develop --command npm run format:check  # report files that would change, and change nothing
nix develop --command npm run lint          # ESLint, with no changes
```

- **TypeScript** uses Prettier, configured in `.prettierrc.json` (`printWidth: 120`, `trailingComma: "all"`). `.prettierignore` skips `dist/`, `node_modules/` and `test/fixtures/`, whose `diagnostics.json` files are generated.
- **TypeSpec** uses the compiler's own formatter, `tsp format`. It has no configuration file.
- **TypeScript lint** uses ESLint 9 with `typescript-eslint`, configured in `eslint.config.js`. It runs the type-aware `recommendedTypeChecked` rules, so it needs the TypeScript project, which `projectService` finds from `tsconfig.json`. Files in `test/` turn off the `no-floating-promises` and `no-unsafe-*` rules, since `node:test` runs each test promise itself and the golden tests read JSON.
- Fix a lint error in the code, not with a disable comment. If a disable is unavoidable, put it on the line before, name the rule, and give the reason after `--`, as `src/collect/context.ts` does.
- **TypeSpec lint** is not run by this project. The compiler has a linter framework with two built-in rules, `unused-using` and `unused-template-parameter`. Enable them with `linter:` in a `tspconfig.yaml`, or with `--linter-rule` on the command line.

## Using the emitter

Import the library in your TypeSpec file, so that `@python_name` resolves, then select the emitter with `--emit`:

```typespec
import "typespec-python";

namespace Pets;

model Dog {
  @python_name("dog_name")
  name: string;
}
```

```sh
npx tsp compile main.tsp --emit typespec-python
```

Output goes to `tsp-output/typespec-python/`. Each namespace becomes a module at its lowercased path: `namespace Pets.Dogs;` is written to `pets/dogs.py`, and every package directory gets an `__init__.py`. A file with declarations outside any namespace is written to the module named after its path, so `path/to/File.tsp` becomes `path/to/file.py`.

If the emitter reports an error, it writes no files.

The generated code uses only the standard library, and needs Python 3.12 or later (PEP 695 generics and `type` aliases). A module with a template parameter default, such as `model Page<T = string>`, needs Python 3.13 (PEP 696). The exception is an HTTP client, described below.

Every method the emitter writes annotates `self` as `typing.Self`, as in `def __post_init__(self: typing.Self) -> None:`. That holds for the methods of a dataclass, a protocol, a client and a generated test.

### HTTP clients

In a program that imports `@typespec/http`, each interface of a `@service` namespace becomes an async [httpx](https://www.python-httpx.org) client. Each operation becomes one method of the client. The class is a dataclass subclass of `typespec_python.http.AsyncServiceClient`, itself a subclass of `httpx.AsyncClient`, which this package ships in `python/` as the `typespec-python-runtime` distribution. The runtime needs Python 3.13 and httpx:

```sh
pip install ./python
```

The flake also builds it: `nix build .#typespec-python-runtime` for Python 3.13, or `typespec-python.lib.runtimeFor pkgs.python315Packages` from another flake for another Python.

The client's name is its interface's Python name, so name it with `@python_name`, as in `@python_name("AsyncDataClient") interface DataApi`. Its URL field (`data_url` for `AsyncDataClient`) defaults to the service's `@server` URL. The constructor takes only these keyword arguments of `httpx.AsyncClient`: `headers`, `timeout`, `transport`, `base_url`, `auth`, `follow_redirects`, `verify` and `trust_env`. It also takes `rate_limiter`, described below. It does not take the URL field, so assign it after construction:

```python
client = AsyncDataClient(timeout=10)
client.data_url = "https://data.example.com"
```

- **Authentication:** an operation's `@useAuth` scheme is passed to the runtime by name, and a subclass's `auth_for` supplies its `httpx.Auth`. Only that operation's requests carry the credentials.
- **Rate limiting:** a client with a `rate_limiter` waits for it before each request that an operation sends, so a loop over pages stays within the service's limits. It is a `typespec_python.ratelimit.RateLimiter`, given to the constructor or assigned later, and a client without one is not delayed:

  ```python
  client = AsyncDataClient(
      rate_limiter=RateLimites(
        limits=[
          RateLimit(150, per=datetime.timedelta(seconds=10)),
        ]
      ),
  )
  ```

  Every limit of the limiter holds at once. A class that combines several clients has the one limiter for all its services, and a request sent without an operation, such as `client.get(...)`, does not wait.
- **Wire names:** `@encodedName("application/json", ...)` and `@header` on a model property are kept in the field's metadata, so a camelCase JSON name or a response header round-trips.
- **Encodings:** `@encode` on a model property, an operation parameter or a scalar says how a value is written when it is not written the default way. The Python type stays the value's own, and the runtime converts it:
  - `@encode(string)` on a number or boolean writes it as text, such as `"12.5"`. A value the service sends as a plain number or boolean is still read.
  - `@encode(DateTimeKnownEncoding.unixTimestamp, int64)` writes a `utcDateTime` as Unix seconds, and `rfc7231` writes it as an HTTP date.
  - `@encode(DurationKnownEncoding.seconds, int32)` and `milliseconds` write a `duration` as a number. A whole number is written without a fraction.
  - `@encode(BytesKnownEncoding.base64url)` writes `bytes` in the URL-safe alphabet, without padding.

  A field keeps its encoding in its metadata, as `metadata={"encode": "unixTimestamp"}`. An encoding on a scalar applies to every field, parameter and response body of that scalar, also when it is optional or in an array. `rfc3339`, `ISO8601` and `base64` are the defaults and add nothing.
- **Flattened query parameters:** a `@flatten` model that is the value of a `@query` parameter is written as one query parameter per field that is not `None`, named the parameter's name, a separator, and the field's JSON name:

  ```typespec
  @flatten
  model Interval<T> { gt?: T; gte?: T; lt?: T; lte?: T; }

  @get op get_rows(@query date?: plainDate[] | Interval<plainDate>): Row[];
  ```

  ```python
  await client.get_rows(date=Interval(gte=datetime.date(2026, 12, 1), lt=datetime.date(2027, 1, 1)))
  # GET /rows?date.gte=2026-12-01&date.lt=2027-01-01
  await client.get_rows(date=[datetime.date(2026, 12, 11)])
  # GET /rows?date=2026-12-11
  ```

  The separator is `"."`, or the argument of `@flatten(":")`. Each field is written as a query parameter of its type is, with its own `@encode`, so a list is comma-joined. A value of the parameter that is not the model is written as a plain query parameter. In a JSON body or a response the model is nested as usual.
- **Dates and times:** a `datetime.datetime` is written as RFC 3339 text, with `Z` for UTC. A naive one has no timezone to write, so sending it raises `ValueError`.
- **Tests from examples:** each `@opExample` on an operation of a client becomes a test of its method. The tests of a module's clients are written beside the module, to `test_data.py` for `data.py`, with one `unittest` test case per client:

  ```typespec
  @opExample(
    #{ parameters: #{ user: "0xabc" }, returnType: #{ data: #{ user: "0xabc", value: 12.5 } } },
    #{ title: "A wallet's value." }
  )
  @route("/value")
  @get
  get_value(@query user: Address): Envelope<PortfolioValue> | DataError;
  ```

  ```python
  class TestAsyncDataClient(unittest.IsolatedAsyncioTestCase):
      async def test_get_value_1(self: typing.Self) -> None:
          """A wallet's value."""
          requests: list[httpx.Request] = []

          def answer(request: httpx.Request) -> httpx.Response:
              requests.append(request)
              return httpx.Response(200, json={"data": {"user": "0xabc", "value": 12.5}})

          client = data.AsyncDataClient(transport=httpx.MockTransport(answer))
          async with client:
              result = await client.get_value(user=data.Address("0xabc"))

          self.assertEqual(requests[0].method, "GET")
          self.assertRegex(requests[0].url.path, "/value$")
          self.assertEqual(
              result,
              data.Envelope[data.PortfolioValue](
                  data=data.PortfolioValue(user=data.Address("0xabc"), value=12.5)
              ),
          )
  ```

  Run them in the output directory with `python -m unittest`. They need the runtime and send nothing over the network. A test passes when the generated client and the runtime handle the example. It cannot tell whether the real service answers that way.

  - **The call:** every parameter the example gives is passed by keyword.
  - **The response:** the transport answers 200 with the example's `returnType` as JSON, which the compiler writes, so an `@encodedName` or `@encode` applies to it. An example without a `returnType` is answered with no body, and only its request is checked.
  - **The checks:** the request's verb, its path against the route, and what the method returns against the `returnType` written as Python.
  - **Names:** a test is `test_<method>_<n>`, numbered from 1 in source order, and the example's title and description are its docstring.
  - **Auth:** a client with an example on an operation that uses `@useAuth` is tested through a subclass whose `auth_for` returns `httpx.Auth()`, which sends the request as it is.
  - **Skipped examples:** an example that cannot be written as a test is skipped with an `unsupported-decorator` warning. That is one that leaves out a required parameter; one whose return value is the `@error` model, or a response with `@statusCode`, `@header` or `@body` properties; and one with a value that has no Python form, such as a date built with `fromISO`, an object typed by a union other than `T | null`, or an object of an `@extern_python` model.
  - **Long numbers:** the JSON body holds a number as a float, so a `decimal` example with more than about 17 digits fails its test unless the field is sent as text with `@encode(string)`.

A spec that imports `@typespec/http` must be able to resolve it, like `typespec-python` itself, from a `node_modules` next to or above it. A project that links this package into its `node_modules` links `node_modules/@typespec` from this package too.

### Options

`dataclass-mutability` sets whether a plain model's dataclass is frozen. The values are `frozen` (the default) and `mutable`. A model's own `@python_dataclass` overrides it, and a model that extends another takes its base's setting. The three ways to set it:

```yaml
# tspconfig.yaml
emit:
  - typespec-python
options:
  typespec-python:
    dataclass-mutability: mutable
```

```sh
npx tsp compile main.tsp --emit typespec-python --option typespec-python.dataclass-mutability=mutable
```

```ts
generatePython(program, { "dataclass-mutability": "mutable" });
```

`error-inherit-order` sets where `builtins.Exception` goes among an error root's bases: `before` (the default) or `after` the model base. A model's own `@python_error` overrides it. It is set the same three ways:

```yaml
# tspconfig.yaml
options:
  typespec-python:
    error-inherit-order: after
```

`numeric-type` sets the Python type of TypeSpec `numeric`: `decimal` (the default, `decimal.Decimal`) or `float`. It is set the same three ways, and a value the option does not name is rejected by the compiler. The `decimal` checks and defaults (`decimal.Decimal` bounds and literals) apply only to `decimal`. A `float` field gets plain number bounds and defaults.

```yaml
# tspconfig.yaml
options:
  typespec-python:
    numeric-type: float
```

The option does not change the `kw_only=True` of every class, or the `eq=False` of an `@error` model, and an `@error` model is never frozen.

A method's docstring writes its sections as Sphinx fields: `:param name:`, `:returns:` and `:raises:`, for projects that build their docs with Sphinx's autodoc.

### Decorators

`@python_name("name")` sets the Python name of a model, enum, union, interface, union variant, enum member, model property or interface operation. The name is used exactly, and must be a valid identifier that is not a hard keyword.

`@python_enum(Python.EnumBase.X)` sets the base class of an enum: `StrEnum`, `IntEnum`, `Flag`, `IntFlag` or `Enum` (the default). The argument is a member of the `Python.EnumBase` enum from `lib/main.tsp`, so the compiler checks it.

`@extern_python("module.path.Name")` marks a model, enum, union, interface or scalar as already implemented in Python. No code is generated for it: references import the module and use the class. The path's last segment is the class name.

`@minValue`, `@maxValue`, `@minValueExclusive` and `@maxValueExclusive` bound a numeric model property. `@minLength`, `@maxLength`, `@minItems` and `@maxItems` bound a string or array model property. The dataclass checks them in `__post_init__`, which raises `ValueError` for a value out of range. `@secret` leaves a property out of `repr()`. `@summary`, `@example`, `@returnsDoc` and `@errorsDoc` add to docstrings. Each is skipped with a warning on any other target.

`@error` makes a model's class a subclass of `builtins.Exception`, so it can be raised. `@python_error(Python.InheritOrder.After)` puts `builtins.Exception` after the model base in the class's bases; the default, `Before`, puts it first.

`@python_str("{key}: {value}")` sets the `__str__` of a model's class from a format string. Each placeholder names a property, as it is named in TypeSpec, and `{name!r}` and `{name:spec}` convert and format it. Only the generated class is affected, so a `@secret` property cannot be named.

In a program that imports `@typespec/http`, `@encodedName("application/json", ...)` and `@header` on a model property set the field's wire name, which the HTTP runtime reads. Without `@typespec/http` they are skipped with a warning.

`@flatten` on a model, also only with `@typespec/http`, writes it as one query parameter per field when it is the value of a `@query` parameter, as "HTTP clients" describes. `@flatten(":")` sets the separator, which is `"."` otherwise. A copy made with `is` is flattened as its source is. Every field must be a scalar, an enum, a literal, a union of those or an array of those.

`@opExample` on an operation of an HTTP client becomes a test of the method in the module's test module, as "HTTP clients" describes. On an operation of any other interface it is skipped with a warning.

Every other decorator is skipped with an `unsupported-decorator` warning.

## Using the emitter as a library

Another emitter can reuse this package. It is private, so install it from a git URL or a local path rather than npm. Import it from the root, which exports everything the package defines:

```ts
import { generatePython, outputFiles } from "typespec-python";

// `program` is a compiled TypeSpec program, a `Program` from `@typespec/compiler`.
const output = generatePython(program);
if (output !== undefined) {
  for (const file of outputFiles(output)) {
    // `file.path` is relative to the output directory. `file.content` is the Python text.
  }
}
```

`generatePython` returns the generated modules in memory and writes nothing. It returns `undefined` when an error was reported. Its optional third argument is a sink that receives the collector's diagnostics, in place of reporting them on the program.

The root exports the IR types (`PyModule`, `PyDecl`, ...), the renderers (`renderModule`, and `renderTestModule` for a module's test module, which `outputFiles` includes), the collector (`collectProgram`, `CollectContext`), the analysis passes, the decorator readers (`getPythonName`, `getPythonEnumBase`, `getExternPython`, `getPythonStr`, `getFlatten`, `getValueBounds`, `getLengthBounds`, `getItemBounds`, `isSecretProperty`), the naming rules and the scalar table (`SCALARS`). Modules can also be imported by path, such as `typespec-python/collect/context`.

These are our recommendations. Nothing is blocked, and each has a reason:

1. **Start from `generatePython`, not `$onEmit`.** It does no file I/O, so you choose where the output goes.
2. **Read decorators through the readers** (`getPythonName`, `getExternPython`), not through `program.stateMap`. The readers also handle template declarations, whose decorators the compiler does not run.
3. **Do not mutate `SCALARS`.** Every user of the package in the same process shares the table, so a change alters their output too. There is no option for a different mapping yet.
4. **Call the collector's ordering functions in order.** Call `beginDeclaration` before converting a declaration, and `beginMember` before each member. Out of order, the collector records wrong dependency edges and notes, and reports no error.
5. **Pin the compiler version if you use the collector or `Entry`.** The collector reads compiler internals that are not public API, and the peer range `^1.19.0` allows any 1.x release.
6. **Import from the root.** Module paths work, but the file layout is internal and can change between releases.
7. **Collector diagnostics carry the `typespec-python/` prefix by default.** That is the compiler's rule for a library's diagnostics. A sink lets you report them under your own library instead, and it receives every diagnostic the collector reports.
8. **Check `program.hasError()` before calling `generatePython`.** The compiler never runs an emitter on a program with errors, but `generatePython` does not check the program's own diagnostics. It also returns `undefined` when the collector reports an error, so check that result before using the modules.

The root's exports follow semver from 1.0. Module paths, and the collector and analysis functions, can change in any release.

## Diagnostics

### Errors

- `invalid-python-name`: A name is not a valid Python identifier, is a hard keyword, would shadow a standard-library module the output imports, or is an HTTP client method that would replace its URL field, a member of `AsyncServiceClient` (`call`, `auth_for`, `rate_limiter`, `service_for`, `decode_error`, `decode_error_as`) or a public member of `httpx.AsyncClient` (such as `get`, `delete`, `send`, `aclose` or `timeout`). Rename it with `@python_name`.
- `invalid-enum-value`: An enum member's value does not suit its `@python_enum` base: a `StrEnum` member needs a string value, an `IntEnum` member needs an integer value if it has one, and a `Flag` or `IntFlag` member needs a non-negative integer value if it has one. A member with no value becomes `enum.auto()` for `IntEnum`, `Flag` and `IntFlag`.
- `name-clash`: Two generated names are the same in one module, or two properties of a model with different origins share a name. Rename one with `@python_name`.
- `invalid-flatten`: A `@flatten` model cannot be written as query parameters: its separator is empty, a field is a `@header` or is not a scalar, an enum, a literal or an array of those, or the name a field is written under, such as `date.gte`, is also another query parameter of the operation.
- `unsupported-feature`: A feature has no mapping: for an HTTP client, a `@cookie` parameter, a multipart or file body, a `@server` URL with parameters, an operation whose `@useAuth` has alternatives, an optional scheme or schemes used together, an `@encode` with an `ArrayEncoding` or an unknown name, a scalar with an `@encode` inside a record, a tuple, a template argument or a union of different encodings, response bodies with different encodings, a `@flatten` model as a `@path` or `@header` parameter, in an array or a record, beside another `@flatten` model in a union, or as a query parameter with `explode` or its own `@encode`; a default value with no Python form, such as a scalar constructor, an object of an `@extern_python` model, or an object that constructs its own model; a model with an indexer such as a `Record<T>` copied or extended, a property whose default is a template parameter, a union with `extends`, an unnamed union variant.
- `unsupported-type`: A type has no mapping: a union expression or a tuple with an object-literal member, a fractional number literal, a template argument that is an object, array or scalar constructor value, a reference to a templated scalar.
- `unsupported-constraint`: A template parameter's `extends` constraint has no Python bound: an object type or a value of one, `numeric`, or a constraint that names another parameter.
- `module-cycle`: Two generated modules import each other.
- `module-conflict`: A generated module has generated submodules, so it would have to be both a file and a package. Move one of the namespaces.
- `test-module-conflict`: The test module of a module whose client has an `@opExample`, such as `test_data` for `data`, is also a generated module or a package of generated modules. Rename one of the namespaces.
- `invalid-extern-python`: An `@extern_python` path is not a dotted path of valid identifiers, its module is generated by the project (a test module included) or sits inside a generated module or contains one, or it is combined with `@python_name` or `@python_enum`.
- `invalid-python-str`: A `@python_str` format is not valid for its model: a placeholder names a property the model does not have, a `@secret` property or a property of an `@extern_python` base, a placeholder is positional or has attribute, index or call syntax, or a brace is unbalanced.
- `http-no-server`: A `@service` namespace that has an HTTP client has no `@server`, so the client has no URL.
- `http-error-models`: An HTTP client's operations name more than one `@error` model. A client decodes every error response as one model.
- `http-no-runtime`: A program with an HTTP client does not import `typespec-python`, so the `Python.Http` declarations of the client's base class are missing. Add `import "typespec-python";`.
- `invalid-error-base`: An `@error` model extends a frozen model. An exception is not frozen, and Python does not let it inherit from a frozen class. Make the base mutable with `@python_dataclass`, or copy its properties with a spread.

### Warnings

- `lossy-mapping`: A type such as `numeric`, `offsetDateTime` or `duration` cannot represent every value. Each field, union variant, operation parameter or return type, or alias that uses that type gets a docstring note.
- `unsupported-declaration`: A declaration has no mapping (a templated `scalar`, unless it is `@extern_python`; a top-level `op` that no interface copies; a templated alias; an alias of an object) and is skipped.
- `unsupported-decorator`: A decorator with no Python meaning on its target is skipped. The ones with a meaning are listed in the Decorators section above, each on the targets it names. Also skipped: `@python_name` on a namespace, which has no Python name to set; a bound on a date, a type parameter, an operation parameter or a union expression other than `T | null`; an `@example` on a template declaration, or one that cannot be written as JSON; and an `@opExample` that cannot be written as a test, as "HTTP clients" describes.
- `unsupported-directive`: A directive is skipped: `#suppress` anywhere, or `#deprecated` on a member.
- `uninstantiated-operation`: A templated operation is never instantiated, so it is omitted.
