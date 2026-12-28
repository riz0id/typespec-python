from __future__ import annotations

import builtins
import dataclasses
import inspect
import json
import typing
import urllib.parse
from collections.abc import Callable, Mapping
from typing import Self

import httpx

from typespec_python.location import Location
from typespec_python.ratelimit import RateLimiter
from typespec_python.verbs import Verbs
from typespec_python.wire import (
    decode,
    encode_json,
    encode_text,
    is_json,
    json_of,
    text,
)

__all__: list[str] = [
    "AsyncServiceClient",
    "Location",
    "Wire",
    "request_note",
    "within",
]


#: The location and wire name of each argument that does not take the default, and then its ``Encoding`` when it has
#: one. A ``Location.QUERY_FLATTEN`` argument has four items: the encoding or ``None``, and then the separator between
#: its wire name and a field's. By default an argument whose name is a ``{name}`` placeholder of the URL is a path
#: parameter, and any other is a query parameter of the same name.
type Wire = Mapping[
    str,
    tuple[Location, str]
    | tuple[Location, str, str]
    | tuple[Location, str, str | None, str],
]


def within(url: str, base: str) -> bool:
    """
    Whether ``url`` is ``base`` or a path under it, so ``https://a.example.com2`` is not within ``https://a.example.com``.

    :param url: The URL of a request.
    :param base: The URL of a service.
    :returns: Whether the service serves ``url``.
    """

    return url == base or url.startswith(base + "/")


class AsyncServiceClient(httpx.AsyncClient):
    """
    The base class of every generated async HTTP client.

    Generated clients inherit this ``__init__``, so they are declared with ``init=False``. The keyword arguments are
    those of :class:`httpx.AsyncClient`, with httpx's defaults, and ``rate_limiter``.
    """

    #: The limiter that each request of :meth:`call` waits for, or ``None`` when
    #: the requests are not rate limited.
    rate_limiter: RateLimiter | None = None

    def __init__(
        self: Self,
        *,
        headers: Mapping[str, str] | None = None,
        timeout: float | httpx.Timeout | None = 5.0,
        transport: httpx.AsyncBaseTransport | None = None,
        base_url: str = "",
        auth: httpx.Auth | None = None,
        follow_redirects: bool = False,
        verify: bool = True,
        trust_env: bool = True,
        rate_limiter: RateLimiter | None = None,
    ) -> None:
        super().__init__(
            headers=headers,
            timeout=timeout,
            transport=transport,
            base_url=base_url,
            auth=auth,
            follow_redirects=follow_redirects,
            verify=verify,
            trust_env=trust_env,
        )

        self.rate_limiter: RateLimiter | None = rate_limiter

    def service_for(self: Self, url: str) -> type[AsyncServiceClient]:
        """
        The client class of the service that serves ``url``.

        A generated client answers for its own origin and defers to the next
        class otherwise. Here no service is left, so the lookup fails.
        :meth:`call` raises the error that the returned class's
        :meth:`decode_error` builds, so a class that combines several clients
        raises each service's own error model.

        :param url: The URL of the request.
        :returns: The client class that serves ``url``.
        :raises LookupError: When no service serves ``url``.
        """

        raise LookupError(f"no service serves {url!r}")

    def auth_for(self: Self, scheme: str) -> httpx.Auth:
        """
        The credentials of an ``@useAuth`` scheme, applied to one request of an
        operation that uses it.

        Only the operations that declare the scheme are sent with it, so a class
        that combines several clients never sends one service's credentials to
        another service. A client whose operations use ``@useAuth`` overrides
        this.

        :param scheme: The id of the authentication scheme, which is the name of
            its TypeSpec model, such as ``"BearerAuth"``.
        :returns: The auth flow that signs or decorates the request.
        :raises LookupError: When the client has no credentials for ``scheme``.
        """

        raise LookupError(f"no credentials for the auth scheme {scheme!r}")

    @staticmethod
    def decode_error(response: httpx.Response) -> Exception:
        """The exception an error response raises.

        A client whose service declares an ``@error`` model overrides it.

        :param response: The error response.
        :returns: The exception to raise.
        """

        error: httpx.HTTPStatusError = httpx.HTTPStatusError(
            f"{response.status_code} {response.reason_phrase} from {response.request.url}",
            request=response.request,
            response=response,
        )
        error.add_note(request_note(response))

        return error

    @staticmethod
    def decode_error_as(model: type[Exception], response: httpx.Response) -> Exception:
        """
        An error response decoded as ``model``, or the default error when
        its body is not one.

        A field of ``model`` whose metadata names a ``"header"`` is read from
        that response header.

        :param model: The ``@error`` model of the service.
        :param response: The error response.
        :returns: The exception to raise.
        """

        try:
            error = decode(
                tp=model,
                data=json_of(response),
                headers=response.headers,
            )
        except (TypeError, ValueError):
            return AsyncServiceClient.decode_error(response)

        error.add_note(request_note(response))

        return error

    @typing.overload
    async def call[T](
        self: Self,
        verb: Verbs,
        url: str,
        response_type: type[T],
        method: Callable[..., object],
        values: Mapping[str, object],
        wire: Wire | None = None,
        *,
        auth: str | None = None,
        encoding: str | None = None,
    ) -> T: ...

    @typing.overload
    async def call(
        self: Self,
        verb: Verbs,
        url: str,
        response_type: object,
        method: Callable[..., object],
        values: Mapping[str, object],
        wire: Wire | None = None,
        *,
        auth: str | None = None,
        encoding: str | None = None,
    ) -> object: ...

    async def call(
        self: Self,
        verb: Verbs,
        url: str,
        response_type: object,
        method: Callable[..., object],
        values: Mapping[str, object],
        wire: Wire | None = None,
        *,
        auth: str | None = None,
        encoding: str | None = None,
    ) -> object:
        """
        Send one operation's request and decode its response as ``response_type``.

        A class is passed as ``type[T]``, and the result is a ``T``. Any other
        type, such as a union, a ``Literal``, an alias or a new type, is passed
        as itself, and the result is an ``object`` that the caller casts.

        A client with a ``rate_limiter`` waits for it just before the request is
        sent, so the request is signed after the wait.

        :param verb: The HTTP method.
        :param url: The URL, with a ``{name}`` placeholder for each path
            parameter.
        :param response_type: The type a successful response decodes to.
        :param method: The generated method. Its signature names the arguments.
        :param values: The method's ``locals()``. An argument that is ``None``
            is not sent.
        :param wire: The location and wire name of each argument that does not
            take the default, its ``Encoding`` when it has one, and the
            separator of a flattened one.
        :param auth: The ``@useAuth`` scheme of the operation, whose credentials
            :meth:`auth_for` gives.
        :param encoding: The ``Encoding`` of the response body, when it is not
            written the default way.
        :returns: The decoded body of a successful response.
        :raises Exception: What :meth:`decode_error` of the class that serves
            ``url`` builds, for an error response.
        """

        params: list[tuple[str, str | float | None]] = []
        headers: dict[str, str] = {}
        fields: dict[str, object] = {}
        body: object = None
        has_body: bool = False

        for name in inspect.signature(method).parameters:
            value: object | None = values.get(name)

            if value is None:
                continue

            location, wire_name, encode, separator = place(name, url, wire)

            match location:
                case Location.PATH:
                    url = url.replace(
                        f"{{{wire_name}}}",
                        urllib.parse.quote(text(value, encode), safe=""),
                    )
                case Location.QUERY:
                    params.append((wire_name, text(value, encode)))
                case Location.QUERY_EXPLODE:
                    items = value if isinstance(value, list | tuple) else [value]
                    params.extend(
                        (wire_name, encode_text(item, encode)) for item in items
                    )
                case Location.QUERY_FLATTEN if dataclasses.is_dataclass(
                    value
                ) and not isinstance(value, type):
                    for f in dataclasses.fields(value):
                        item: object = getattr(value, f.name)
                        if item is not None:
                            field_name: str = f.metadata.get("json", f.name)
                            params.append(
                                (
                                    f"{wire_name}{separator or '.'}{field_name}",
                                    text(item, f.metadata.get("encode")),
                                )
                            )
                case Location.QUERY_FLATTEN:
                    params.append((wire_name, text(value, encode)))
                case Location.HEADER:
                    headers[wire_name] = text(value, encode)
                case Location.BODY:
                    body, has_body = encode_json(value, encode), True
                case Location.FIELD:
                    fields[wire_name] = encode_json(value, encode)

        if fields:
            body, has_body = fields, True

        content: bytes | None = None

        if has_body:
            content = json.dumps(body).encode()
            headers.setdefault("Content-Type", "application/json")

        request: httpx.Request = self.build_request(
            method=verb,
            url=url,
            params=params,
            headers=headers,
            content=content,
        )

        if self.rate_limiter is not None:
            await self.rate_limiter.acquire()

        response: httpx.Response = await self.send(
            request=request,
            auth=httpx.USE_CLIENT_DEFAULT if auth is None else self.auth_for(auth),
        )

        if response.is_error:
            raise self.service_for(url).decode_error(response)

        if response_type is type(None) or not response.content:
            return None

        json_body: bool = is_json(response)

        if not json_body:
            match response_type:
                case builtins.str:
                    return response.text
                case builtins.bytes:
                    return response.content

        try:
            data: object = json_of(response)
        except ValueError as error:
            if json_body:
                raise
            content_type = response.headers.get("content-type")
            raise TypeError(
                f"cannot decode a {content_type} body as {response_type!r}"
            ) from error

        return decode(response_type, data, headers=response.headers, encoding=encoding)


def place(
    name: str,
    url: str,
    wire: Wire | None = None,
) -> tuple[Location, str, str | None, str | None]:
    """
    The location, wire name, encoding and separator of an argument: from
    ``wire``, or else the default.

    :param name: The name of the argument.
    :param url: The URL, with a ``{name}`` placeholder for each path parameter.
    :param wire: The location and wire name of each argument that does not take
        the default, its encoding, and the separator of a flattened one.
    :returns: The location, the wire name, the ``Encoding`` or ``None``, and the
        separator or ``None``.
    """

    if wire is not None and name in wire:
        entry = wire[name]
        return (
            entry[0],
            entry[1],
            entry[2] if len(entry) >= 3 else None,
            entry[3] if len(entry) == 4 else None,
        )
    else:
        location = Location.PATH if f"{{{name}}}" in url else Location.QUERY
        return location, name, None, None


def request_note(response: httpx.Response) -> str:
    """
    The note an error gets, naming its request and status:
    ``GET https://api.example.com/v2/x -> 404``.

    :param response: The error response.
    :returns: The note.
    """

    return f"{response.request.method} {response.request.url} -> {response.status_code}"
