# HTTP clients

When a program imports `@typespec/http`, each interface of a `@service` namespace becomes an async httpx client. Each operation becomes one method.

The work is split in two:

- **The runtime does the HTTP work.** The runtime is `python/typespec_python/http.py`, written by hand and shipped as `typespec-python-runtime`. Its `AsyncServiceClient` encodes arguments, sends requests, raises errors and decodes JSON into the generated types.
- **The emitter writes thin subclasses.** Each line of a subclass comes from one fact that `@typespec/http` resolves: the verb, the route, the parameter locations, the success body, the `@error` model and the `@server` URL.

`lib/main.tsp` declares the base class as `Python.Http.AsyncServiceClient`, marked `@extern_python("typespec_python.http.AsyncServiceClient")`. A client refers to it like any other extern class, so the import of `typespec_python.http` and the module-conflict checks are the existing ones.

## Rules

### Which interfaces are clients

- A client is an interface in a `@service` namespace, in a program that imports `@typespec/http`.
- Any other interface is a `typing.Protocol`, as before. That includes an interface in a program without `@typespec/http`, even when its namespace is a `@service`.

### The class

- The class name is the interface's Python name, so rename it with `@python_name`.
- The class is `@dataclasses.dataclass(kw_only=True, eq=False, repr=False)`, a subclass of `typespec_python.http.AsyncServiceClient`. The docstring is the interface's doc.
- The URL field is named from the class name, `<snake case stem>_url`. The stem is the name without an `Async` prefix and without a `Client`, `Api` or `Service` suffix. `AsyncDataClient` and `DataApi` both give `data_url`, and a name with no stem left gives `base_url`.
- The URL field defaults to the first `@server` URL of the service, without a trailing `/`. Its `#:` doc is the server's description.
  - A service with no `@server` is `http-no-server`.
  - A server URL with parameters is `unsupported-feature`.
  - The field belongs to the instance, so `AsyncDataClient(data_url=...)` points one client at another origin.
- `service_for(url)` returns the class when `url` starts with the URL field. Otherwise it asks `super()`. The root raises `LookupError`.
- The client's `@error` model is the one `@error` model among the response types of its operations. `decode_error` is a static method that decodes an error response as that model, through `decode_error_as`.
  - A client with no `@error` model keeps the root's `decode_error`, which raises `httpx.HTTPStatusError`.
  - More than one `@error` model is `http-error-models`.
- An operation inherited with `extends` is a method of the client like its own, since the base class is the runtime's.

### Methods

- Each method is `async`. Its parameters are converted like a protocol method's: a required parameter is positional, and parameters from the first optional one on are keyword-only, defaulting to `None`.
- A method name that would replace a member of the base or the URL field is `invalid-python-name`. Those names are `call`, `call_any`, `aclose`, `service_for`, `decode_error`, `decode_error_as`, `http_client` and `timeout`.
- The return type comes from the success responses, those that are not an `@error` model.
  - It is the body type of each success response, joined into a union when there are several.
  - A response with no body is `None`, and so is `void`.
  - An error response is raised, so it is not part of the return type.
- The body calls `self.call(verb, self.<url field> + path, ReturnType, self.<method>, locals())`. The path is the operation's route, with a `{name}` placeholder for each path parameter.
- `call` takes the return type as `type[T]`, which ty accepts only for a class. That covers a builtin, a dataclass, an enum, `list`, `dict`, `tuple`, `typing.Any` and `type(None)` for `None`. Any other return type is cast: `typing.cast(R, await self.call_any(..., R, ...))`. Those types are a union, a `Literal`, a `type` alias and a new type.
- A method that returns `None` awaits the call, and does not return it.
- The docstring is the operation's doc, then the route as a paragraph: ``` ``GET /v2/positions`` ```.
  - An `Args:` section follows, with the doc of each parameter that has one.
  - Then come `Returns:` and `Errors:` from `@returnsDoc` and `@errorsDoc`, and the lossy and range notes, as for a protocol method.

### Parameter placement

- By default, `call` sends a parameter whose name is a `{name}` placeholder of the URL as a path parameter. Any other parameter is a query parameter with the same name.
- A parameter placed some other way is listed in a sixth argument, `wire`, as `{"python_name": (location, wire_name)}`. Only those parameters are listed, and a method whose parameters all take the default has no `wire`. The locations are:
  - `query`: a query parameter whose wire name differs, such as `@query("sortBy") sort_by`.
  - `query*`: a query parameter with `explode: true`, whose list value repeats the parameter.
  - `path`: a path parameter whose wire name differs.
  - `header`: a `@header` parameter, by its header name.
  - `body`: the `@body` or `@bodyRoot` parameter, the whole JSON body.
  - `field`: a property of the implicit JSON body.
- A `@cookie` parameter, a multipart or file body, and a multipart response body are `unsupported-feature`.

### Encoding and decoding, in the runtime

- A `None` argument is not sent.
- Values are encoded as follows:
  - A list in a path, query or header is comma-joined (`explode: false`).
  - An enum is sent as its value, and a new type as its underlying value. A `bool` is `true` or `false`.
  - A date or time is sent in ISO 8601, and a `timedelta` as an ISO 8601 duration.
  - A path value is percent-encoded, `/` included.
  - A dataclass body is a JSON object of its fields, leaving out those that are `None`.
- A 4xx or 5xx response raises `decode_error(response)`. A response with no content returns `None`.
- A JSON body is decoded by walking the return type:
  - dataclasses, including generic ones, whose type parameters are resolved from the arguments;
  - enums, `Literal`, new types and `type` aliases;
  - unions, whose members are tried in order;
  - `list`, `dict`, `tuple`, and the scalars of [scalar-type-mapping](scalar-type-mapping.md).
  - A JSON number with a fraction is read as a `decimal.Decimal`, so a `decimal.Decimal` field is exact.
- A non-JSON response decodes to `str` or `bytes` when that is the return type.

### Gaps

- Only an async client is generated. A sync `ServiceClient` would have the same shape.
- JSON names are the dataclass field names. A property renamed with `@python_name` or `@encodedName` does not round-trip.
- A named union's variant class that wraps a scalar or a tuple, such as `ShapeSquare(value=...)`, is never matched by the decoder. The decoder tries it as an object with a `value` property.
- Authentication (`@useAuth`) is not read. Pass an `httpx.AsyncClient` that sets the credentials as `http_client`.

## Example

```typespec
import "@typespec/http";

using Http;

@service(#{ title: "Data API" })
@server("https://data-api.polymarket.com/", "The Data API's origin.")
namespace Data;

@error
model DataError {
  error: string;
}

@route("/v2")
@python_name("AsyncDataClient")
interface DataApi {
  @route("/value")
  @get
  get_value(@query user: Address, @query condition?: ConditionId[]): Envelope<PortfolioValue> | DataError;

  @route("/positions/{id}")
  @get
  get_position(
    @path id: string,
    @query(#{ explode: true }) tag?: string[],
    @query("sortBy") sort_by?: string,
  ): Envelope<Position> | DataError;
}
```

```python
@dataclasses.dataclass(kw_only=True, eq=False, repr=False)
class AsyncDataClient(typespec_python.http.AsyncServiceClient):
    #: The Data API's origin.
    data_url: str = "https://data-api.polymarket.com"

    @typing.override
    def service_for(self, url: str) -> type[typespec_python.http.AsyncServiceClient]:
        return (
            AsyncDataClient
            if url.startswith(self.data_url)
            else super().service_for(url)
        )

    @staticmethod
    @typing.override
    def decode_error(response: httpx.Response) -> Exception:
        return typespec_python.http.AsyncServiceClient.decode_error_as(
            DataError, response
        )

    async def get_value(
        self, user: Address, *, condition: list[ConditionId] | None = None
    ) -> Envelope[PortfolioValue]:
        """``GET /v2/value``"""
        return await self.call(
            "GET",
            self.data_url + "/v2/value",
            Envelope[PortfolioValue],
            self.get_value,
            locals(),
        )

    async def get_position(
        self, id: str, *, tag: list[str] | None = None, sort_by: str | None = None
    ) -> Envelope[Position]:
        """``GET /v2/positions/{id}``"""
        return await self.call(
            "GET",
            self.data_url + "/v2/positions/{id}",
            Envelope[Position],
            self.get_position,
            locals(),
            {"tag": ("query*", "tag"), "sort_by": ("query", "sortBy")},
        )
```

The full output is the golden fixture `test/fixtures/http-client/expected/data.py`.
