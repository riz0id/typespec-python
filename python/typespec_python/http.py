from __future__ import annotations

import base64
import builtins
import contextlib
import dataclasses
import datetime
import decimal
import enum
import functools
import inspect
import json
import operator
import re
import types
import typing
import urllib.parse
from collections.abc import Callable, Mapping
from enum import StrEnum
from typing import Self

import httpx

from typespec_python.verbs import Verbs

__all__: list[str] = [
    "AsyncServiceClient",
    "Location",
    "Wire",
    "decode",
    "decode_header",
    "encode_json",
    "encode_text",
    "request_note",
]


class Location(StrEnum):
    """Where an argument goes in a request.

    ``path`` fills the ``{name}`` placeholder of the URL, ``query`` is a query parameter whose list value is
    comma-joined, and ``query*`` is one whose list value repeats the parameter. ``header`` is a request header.
    ``body`` is the whole JSON body, and ``field`` is one property of a JSON object body.
    """

    PATH = "path"
    QUERY = "query"
    QUERY_EXPLODE = "query*"
    HEADER = "header"
    BODY = "body"
    FIELD = "field"


#: Where a generated client writes an argument: the values of ``Location``, which the generator emits as strings.
type WireLocation = typing.Literal["path", "query", "query*", "header", "body", "field"]

#: The location and wire name of each argument that does not take the default. By default an argument whose name is a
#: ``{name}`` placeholder of the URL is a path parameter, and any other is a query parameter of the same name.
type Wire = Mapping[str, tuple[WireLocation, str]]


class AsyncServiceClient(httpx.AsyncClient):
    """
    The base class of every generated async HTTP client.

    Generated clients inherit this ``__init__``, so they are declared with ``init=False``. The keyword arguments are
    those of :class:`httpx.AsyncClient`, with httpx's defaults.
    """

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
    ) -> object:
        """
        Send one operation's request and decode its response as ``response_type``.

        A class is passed as ``type[T]``, and the result is a ``T``. Any other
        type, such as a union, a ``Literal``, an alias or a new type, is passed
        as itself, and the result is an ``object`` that the caller casts.

        :param verb: The HTTP method.
        :param url: The URL, with a ``{name}`` placeholder for each path
            parameter.
        :param response_type: The type a successful response decodes to.
        :param method: The generated method. Its signature names the arguments.
        :param values: The method's ``locals()``. An argument that is ``None``
            is not sent.
        :param wire: The location and wire name of each argument that does not
            take the default.
        :param auth: The ``@useAuth`` scheme of the operation, whose credentials
            :meth:`auth_for` gives.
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

            location, wire_name = place(name, url, wire)

            match location:
                case Location.PATH:
                    url = url.replace(
                        f"{{{wire_name}}}", urllib.parse.quote(text(value), safe="")
                    )
                case Location.QUERY:
                    params.append((wire_name, text(value)))
                case Location.QUERY_EXPLODE:
                    items = value if isinstance(value, list | tuple) else [value]
                    params.extend((wire_name, encode_text(item)) for item in items)
                case Location.HEADER:
                    headers[wire_name] = text(value)
                case Location.BODY:
                    body, has_body = encode_json(value), True
                case Location.FIELD:
                    fields[wire_name] = encode_json(value)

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

        response: httpx.Response = await self.send(
            request=request,
            auth=httpx.USE_CLIENT_DEFAULT if auth is None else self.auth_for(auth),
        )

        if response.is_error:
            raise self.service_for(url).decode_error(response)

        if response_type is type(None) or not response.content:
            return None

        if not is_json(response):
            match response_type:
                case builtins.str:
                    return response.text
                case builtins.bytes:
                    return response.content

        return decode(response_type, json_of(response), headers=response.headers)


def place(
    name: str,
    url: str,
    wire: Wire | None = None,
) -> tuple[Location, str]:
    """
    The location and wire name of an argument: from ``wire``, or else the default.

    :param name: The name of the argument.
    :param url: The URL, with a ``{name}`` placeholder for each path parameter.
    :param wire: The location and wire name of each argument that does not take the default.
    :returns: The location and the wire name.
    """

    if wire is not None and name in wire:
        location, wire_name = wire[name]
        return Location(location), wire_name
    else:
        return (Location.PATH, name) if f"{{{name}}}" in url else (Location.QUERY, name)


def text(value: object) -> str:
    """
    A path, query or header value: a list is comma-joined, as ``explode: false`` writes it.

    :param value: The value of the argument.
    :returns: Its text.
    """

    match value:
        case list() | tuple():
            return ",".join(encode_text(item) for item in value)
        case _:
            return encode_text(value)


def encode_text(value: object) -> str:
    """
    One value as the text of a path, query or header parameter.

    :param value: The value.
    :returns: Its text.
    """

    match value:
        case bool():
            return "true" if value else "false"
        case enum.Enum():
            return encode_text(value.value)
        case datetime.datetime() | datetime.date() | datetime.time():
            return value.isoformat()
        case datetime.timedelta():
            return duration(value)
        case bytes():
            return base64.b64encode(value).decode()
        case _:
            return str(value)


def encode_json(value: object) -> object:
    """
    A value as JSON data.

    A dataclass is an object of its fields, without those that are ``None``. A field is written under its metadata's
    ``"json"`` name when it has one, and a field whose metadata names a ``"header"`` is not part of the body.

    :param value: The value.
    :returns: Its JSON data.
    """

    match value:
        case _ if dataclasses.is_dataclass(value) and not isinstance(value, type):
            return {
                f.metadata.get("json", f.name): encode_json(getattr(value, f.name))
                for f in dataclasses.fields(value)
                if getattr(value, f.name) is not None and "header" not in f.metadata
            }
        case enum.Enum():
            return encode_json(value.value)
        case list() | tuple():
            return [encode_json(item) for item in value]
        case dict():
            return {str(k): encode_json(v) for k, v in value.items()}
        case decimal.Decimal():
            return float(value)
        case (
            datetime.datetime()
            | datetime.date()
            | datetime.time()
            | datetime.timedelta()
            | bytes()
        ):
            return encode_text(value)
        case _:
            return value


def duration(value: datetime.timedelta) -> str:
    """
    An ISO 8601 duration, such as ``P1DT2H3M4.5S``.

    :param value: The duration.
    :returns: Its ISO 8601 text.
    """

    sign: str = "-" if value < datetime.timedelta(0) else ""

    delta: datetime.timedelta = abs(value)
    hours, rest = divmod(delta.seconds, 3600)
    minutes, seconds = divmod(rest, 60)

    second_text: str = (
        f"{seconds}.{delta.microseconds:06d}".rstrip("0").rstrip(".")
        if delta.microseconds
        else str(seconds)
    )
    days: str = f"{delta.days}D" if delta.days else ""
    time: str = "".join(
        part
        for part, present in (
            (f"{hours}H", hours),
            (f"{minutes}M", minutes),
            (f"{second_text}S", seconds or delta.microseconds),
        )
        if present
    )

    if days or time:
        return f"{sign}P{days}{'T' + time if time else ''}"
    else:
        return "PT0S"


DURATION = re.compile(
    r"(?P<sign>-)?P(?:(?P<days>\d+(?:\.\d+)?)D)?"
    r"(?:T(?:(?P<hours>\d+(?:\.\d+)?)H)?(?:(?P<minutes>\d+(?:\.\d+)?)M)?(?:(?P<seconds>\d+(?:\.\d+)?)S)?)?"
)


def parse_duration(source: str) -> datetime.timedelta:
    """
    An ISO 8601 duration of days, hours, minutes and seconds.

    :param source: The ISO 8601 text.
    :returns: The duration.
    :raises ValueError: When ``source`` is not an ISO 8601 duration.
    """

    match DURATION.fullmatch(source), source:
        case (None, _) | (_, "P" | "PT" | "-P" | "-PT"):
            raise ValueError(f"not an ISO 8601 duration: {source!r}")
        case re.Match() as found, _:
            parts = {
                k: float(v)
                for k, v in found.groupdict().items()
                if k != "sign" and v is not None
            }
            delta = datetime.timedelta(**parts)
            return -delta if found["sign"] else delta


def is_json(response: httpx.Response) -> bool:
    media = (
        response.headers.get("content-type", "application/json")
        .split(";")[0]
        .strip()
        .lower()
    )
    return media == "application/json" or media.endswith("+json")


def json_of(response: httpx.Response) -> object:
    """
    The JSON body of a response. A number with a fraction is a ``Decimal``, so a ``decimal.Decimal`` is exact.

    :param response: The response.
    :returns: Its JSON body.
    """

    return json.loads(response.content, parse_float=decimal.Decimal)


def request_note(response: httpx.Response) -> str:
    """
    The note an error gets, naming its request and status: ``GET https://api.example.com/v2/x -> 404``.

    :param response: The error response.
    :returns: The note.
    """
    request = response.request
    return f"{request.method} {request.url} -> {response.status_code}"


def substitute(
    tp: object,
    mapping: Mapping[object, object],
) -> object:
    """
    A type with each type parameter in ``mapping`` replaced by its argument.

    :param tp: The type.
    :param mapping: The argument of each type parameter.
    :returns: The type with its parameters replaced.
    """

    if not mapping:
        return tp

    if isinstance(tp, typing.TypeVar):
        return mapping.get(tp, tp)

    origin = typing.get_origin(tp)
    args = typing.get_args(tp)

    if origin is None or not args:
        return tp

    new_args = tuple(substitute(a, mapping) for a in args)

    match origin:
        case types.UnionType | typing.Union:
            return functools.reduce(operator.or_, new_args)
        case typing.Literal:
            return tp
        case _:
            return typing.cast(typing.Any, origin)[new_args]


def decode(
    tp: object,
    data: object,
    *,
    headers: Mapping[str, str] | None = None,
) -> typing.Any:
    """
    JSON data decoded as ``tp``, a type that the emitter writes.

    A dataclass field is read from its metadata's ``"json"`` name when it has one. When ``tp`` is a dataclass, a field
    whose metadata names a ``"header"`` is read from ``headers``, the response headers, instead of from ``data``.

    :param tp: The type to decode as.
    :param data: The JSON data.
    :param headers: The response headers.
    :returns: The decoded value.
    :raises TypeError: When ``data`` is not a ``tp``.
    """

    if headers is not None:
        cls = typing.get_origin(tp) or tp

        if isinstance(cls, type) and dataclasses.is_dataclass(cls):
            return decode_dataclass(cls, typing.get_args(tp), data, headers)
    if tp is typing.Any or tp is object:
        return data
    match tp:
        case None | types.NoneType:
            if data is None:
                return None
            raise TypeError(f"expected null, got {data!r}")
        case typing.TypeAliasType():
            return decode(tp.__value__, data)
        case typing.NewType():
            return decode(tp.__supertype__, data)

    origin = typing.get_origin(tp)
    args = typing.get_args(tp)
    match origin:
        case types.UnionType | typing.Union:
            errors: list[str] = []
            for member in args:
                try:
                    return decode(member, data)
                except (TypeError, ValueError) as error:
                    errors.append(str(error))
            raise TypeError(f"{data!r} is none of {tp}: {'; '.join(errors)}")
        case typing.TypeAliasType():
            return decode(
                substitute(
                    origin.__value__,
                    dict(zip(origin.__type_params__, args, strict=True)),
                ),
                data,
            )
        case typing.Literal:
            for value in args:
                literal = value.value if isinstance(value, enum.Enum) else value
                if data == literal and type(data) is type(literal):
                    return value
            raise TypeError(f"{data!r} is not one of {args}")
        case builtins.list:
            match data:
                case list():
                    return [decode(args[0], item) for item in data]
                case _:
                    raise TypeError(f"expected a list, got {data!r}")
        case builtins.dict:
            match data:
                case dict():
                    return {key: decode(args[1], value) for key, value in data.items()}
                case _:
                    raise TypeError(f"expected an object, got {data!r}")
        case builtins.tuple:
            match data:
                case list():
                    items = () if args == ((),) else args
                    if len(items) != len(data):
                        raise TypeError(f"expected {len(items)} items, got {data!r}")
                    return tuple(
                        decode(item, value)
                        for item, value in zip(items, data, strict=True)
                    )
                case _:
                    raise TypeError(f"expected an array, got {data!r}")

    cls = origin if origin is not None else tp
    if not isinstance(cls, type):
        raise TypeError(f"cannot decode {tp!r}")
    if dataclasses.is_dataclass(cls):
        return decode_dataclass(cls, args, data)
    if issubclass(cls, enum.Enum):
        return cls(data)
    return decode_scalar(cls, data)


def decode_dataclass(
    cls: type,
    args: tuple[object, ...],
    data: object,
    headers: Mapping[str, str] | None = None,
) -> object:
    if not isinstance(data, dict):
        raise TypeError(f"expected an object for {cls.__name__}, got {data!r}")
    hints = typing.get_type_hints(cls)
    mapping: dict[object, object] = dict(
        zip(getattr(cls, "__type_params__", ()), args, strict=False)
    )
    kwargs: dict[str, object] = {}
    for f in dataclasses.fields(typing.cast(typing.Any, cls)):
        if not f.init:
            continue
        hint = substitute(hints[f.name], mapping)
        header = f.metadata.get("header")
        if header is not None:
            if headers is not None and header in headers:
                with contextlib.suppress(TypeError, ValueError, ArithmeticError):
                    kwargs[f.name] = decode_header(hint, headers[header])
            continue
        key = f.metadata.get("json", f.name)
        if key in data:
            kwargs[f.name] = decode(hint, data[key])
    return cls(**kwargs)


def decode_header(tp: object, raw: str) -> typing.Any:
    """A header's text, ``raw``, decoded as ``tp``.

    It is decoded as a string first, such as a date or an enum value, and else as the JSON value it spells, such as a
    number or a boolean.

    :param tp: The type to decode as.
    :param raw: The text of the header.
    :returns: The decoded value.
    :raises TypeError: When ``raw`` is neither.
    :raises ValueError: When ``raw`` is neither.
    """
    try:
        return decode(tp, raw)
    except (TypeError, ValueError, ArithmeticError):
        return decode(tp, json.loads(raw, parse_float=decimal.Decimal))


def decode_scalar(cls: type, data: object) -> object:
    match cls, data:
        case builtins.bool, bool():
            return data
        case builtins.int, int() if not isinstance(data, bool):
            return data
        case builtins.float, int() | float() | decimal.Decimal() if not isinstance(
            data, bool
        ):
            return float(data)
        case decimal.Decimal, int() | decimal.Decimal() | str() if not isinstance(
            data, bool
        ):
            return decimal.Decimal(data)
        case builtins.str, str():
            return data
        case builtins.bytes, str():
            return base64.b64decode(data)
        case datetime.datetime, str():
            return datetime.datetime.fromisoformat(data)
        case datetime.date, str():
            return datetime.date.fromisoformat(data)
        case datetime.time, str():
            return datetime.time.fromisoformat(data)
        case datetime.timedelta, str():
            return parse_duration(data)
        case (
            (
                builtins.bool
                | builtins.int
                | builtins.float
                | decimal.Decimal
                | builtins.str
                | builtins.bytes
                | datetime.datetime
                | datetime.date
                | datetime.time
                | datetime.timedelta
            ),
            _,
        ):
            raise TypeError(f"expected {cls.__name__}, got {data!r}")
        case _:
            raise TypeError(f"cannot decode {cls.__name__}")
