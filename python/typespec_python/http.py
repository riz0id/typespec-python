from __future__ import annotations

import base64
import builtins
import contextlib
import dataclasses
import datetime
import decimal
import email.utils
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
    "Encoding",
    "Location",
    "Wire",
    "decode",
    "decode_header",
    "encode_json",
    "encode_text",
    "request_note",
    "within",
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


class Encoding(StrEnum):
    """How a value is written on the wire when it is not written the default way, as TypeSpec's ``@encode`` declares.

    ``string`` is a number or a boolean written as text, such as ``"12.5"``. ``unixTimestamp`` is a date and time as a
    whole number of seconds since the Unix epoch, and ``rfc7231`` is one as an HTTP date. ``seconds`` and
    ``milliseconds`` are a duration as a number. ``base64url`` is bytes in the URL-safe base64 alphabet.

    A generated dataclass names the encoding of a field in the field's metadata, under ``"encode"``.
    """

    STRING = "string"
    UNIX_TIMESTAMP = "unixTimestamp"
    RFC7231 = "rfc7231"
    SECONDS = "seconds"
    MILLISECONDS = "milliseconds"
    BASE64URL = "base64url"


#: The location and wire name of each argument that does not take the default, and then its ``Encoding`` when it has
#: one. By default an argument whose name is a ``{name}`` placeholder of the URL is a path parameter, and any other is
#: a query parameter of the same name.
type Wire = Mapping[str, tuple[Location, str] | tuple[Location, str, str]]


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

        :param verb: The HTTP method.
        :param url: The URL, with a ``{name}`` placeholder for each path
            parameter.
        :param response_type: The type a successful response decodes to.
        :param method: The generated method. Its signature names the arguments.
        :param values: The method's ``locals()``. An argument that is ``None``
            is not sent.
        :param wire: The location and wire name of each argument that does not
            take the default, and its ``Encoding`` when it has one.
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

            location, wire_name, encode = place(name, url, wire)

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
) -> tuple[Location, str, str | None]:
    """
    The location, wire name and encoding of an argument: from ``wire``, or else the default.

    :param name: The name of the argument.
    :param url: The URL, with a ``{name}`` placeholder for each path parameter.
    :param wire: The location and wire name of each argument that does not take the default, and its encoding.
    :returns: The location, the wire name, and the ``Encoding`` or ``None``.
    """

    if wire is not None and name in wire:
        entry = wire[name]
        return entry[0], entry[1], entry[2] if len(entry) == 3 else None
    else:
        location = Location.PATH if f"{{{name}}}" in url else Location.QUERY
        return location, name, None


def text(value: object, encoding: str | None = None) -> str:
    """
    A path, query or header value: a list is comma-joined, as ``explode: false`` writes it.

    :param value: The value of the argument.
    :param encoding: The ``Encoding`` of the value, or of each item of a list.
    :returns: Its text.
    """

    match value:
        case list() | tuple():
            return ",".join(encode_text(item, encoding) for item in value)
        case _:
            return encode_text(value, encoding)


def aware(value: datetime.datetime) -> datetime.datetime:
    """
    A date and time that has a timezone, which one on the wire needs.

    :param value: The date and time.
    :returns: ``value``.
    :raises ValueError: When ``value`` is naive.
    """

    if value.utcoffset() is None:
        raise ValueError(
            "a naive datetime is ambiguous; give it a timezone, such as datetime.UTC"
        )
    return value


def encode_as(value: object, encoding: str) -> object:
    """
    One value as the JSON data its ``Encoding`` writes: text or a number.

    :param value: The value.
    :param encoding: Its ``Encoding``.
    :returns: Its JSON data.
    :raises TypeError: When ``encoding`` does not apply to ``value``.
    :raises ValueError: When ``encoding`` is not an ``Encoding``, or ``value`` is a naive date and time.
    """

    match Encoding(encoding), value:
        case Encoding.STRING, _:
            return encode_text(value)
        case Encoding.UNIX_TIMESTAMP, datetime.datetime():
            return int(aware(value).timestamp())
        case Encoding.RFC7231, datetime.datetime():
            return email.utils.format_datetime(
                aware(value).astimezone(datetime.UTC), usegmt=True
            )
        case Encoding.SECONDS, datetime.timedelta():
            return whole(value / datetime.timedelta(seconds=1))
        case Encoding.MILLISECONDS, datetime.timedelta():
            return whole(value / datetime.timedelta(milliseconds=1))
        case Encoding.BASE64URL, bytes():
            return base64.urlsafe_b64encode(value).decode().rstrip("=")
        case _:
            raise TypeError(f"cannot encode {value!r} as {encoding}")


def whole(number: float) -> int | float:
    """
    A number as an ``int`` when it has no fraction, so 7 seconds are written ``7``.

    :param number: The number.
    :returns: The same number.
    """

    return int(number) if number.is_integer() else number


def encode_text(value: object, encoding: str | None = None) -> str:
    """
    One value as the text of a path, query or header parameter.

    :param value: The value.
    :param encoding: Its ``Encoding``, when it is not written the default way.
    :returns: Its text.
    """

    if encoding is not None:
        return encode_text(encode_as(value, encoding))

    match value:
        case bool():
            return "true" if value else "false"
        case enum.Enum():
            return encode_text(value.value)
        case datetime.datetime():
            # A UTC date and time ends in ``Z``, as RFC 3339 writes it.
            stamp = aware(value).isoformat()
            utc = value.utcoffset() == datetime.timedelta(0)
            return stamp.removesuffix("+00:00") + "Z" if utc else stamp
        case datetime.date() | datetime.time():
            return value.isoformat()
        case datetime.timedelta():
            return duration(value)
        case bytes():
            return base64.b64encode(value).decode()
        case _:
            return str(value)


def encode_json(value: object, encoding: str | None = None) -> object:
    """
    A value as JSON data.

    A dataclass is an object of its fields, without those that are ``None``. A field is written under its metadata's
    ``"json"`` name when it has one, with its metadata's ``"encode"`` as its encoding, and a field whose metadata names
    a ``"header"`` is not part of the body.

    :param value: The value.
    :param encoding: The ``Encoding`` of the value, or of each item of a list or an object, when it is not written the
        default way.
    :returns: Its JSON data.
    """

    match value:
        case _ if dataclasses.is_dataclass(value) and not isinstance(value, type):
            return {
                f.metadata.get("json", f.name): encode_json(
                    getattr(value, f.name), f.metadata.get("encode")
                )
                for f in dataclasses.fields(value)
                if getattr(value, f.name) is not None and "header" not in f.metadata
            }
        case list() | tuple():
            return [encode_json(item, encoding) for item in value]
        case dict():
            return {str(k): encode_json(v, encoding) for k, v in value.items()}
        case None:
            return None
        case _ if encoding is not None:
            return encode_as(value, encoding)
        case enum.Enum():
            return encode_json(value.value)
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

    found = DURATION.fullmatch(source)
    parts: dict[str, float] = (
        {}
        if found is None
        else {
            k: float(v)
            for k, v in found.groupdict().items()
            if k != "sign" and v is not None
        }
    )

    # No part matches for ``P``, ``PT``, ``-P`` and ``-PT``, which are not durations.
    if found is None or not parts:
        raise ValueError(f"not an ISO 8601 duration: {source!r}")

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
    encoding: str | None = None,
) -> typing.Any:
    """
    JSON data decoded as ``tp``, a type that the emitter writes.

    A dataclass field is read from its metadata's ``"json"`` name when it has one, with its metadata's ``"encode"`` as
    its encoding. When ``tp`` is a dataclass, a field whose metadata names a ``"header"`` is read from ``headers``, the
    response headers, instead of from ``data``.

    :param tp: The type to decode as.
    :param data: The JSON data.
    :param headers: The response headers.
    :param encoding: The ``Encoding`` of the value, when it is not written the default way. It reaches the value
        through a union, an alias, a new type, and the items of a list or an object.
    :returns: The decoded value.
    :raises TypeError: When ``data`` is not a ``tp``.
    """

    if tp is typing.Any or tp is object:
        return data
    match tp:
        case None | types.NoneType:
            if data is None:
                return None
            raise TypeError(f"expected null, got {data!r}")
        case typing.TypeAliasType():
            return decode(tp.__value__, data, headers=headers, encoding=encoding)
        case typing.NewType():
            return decode(tp.__supertype__, data, headers=headers, encoding=encoding)

    origin = typing.get_origin(tp)
    args = typing.get_args(tp)
    match origin:
        case types.UnionType | typing.Union:
            errors: list[str] = []
            for member in args:
                try:
                    return decode(member, data, headers=headers, encoding=encoding)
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
                headers=headers,
                encoding=encoding,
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
                    return [decode(args[0], item, encoding=encoding) for item in data]
                case _:
                    raise TypeError(f"expected a list, got {data!r}")
        case builtins.dict:
            match data:
                case dict():
                    return {
                        key: decode(args[1], value, encoding=encoding)
                        for key, value in data.items()
                    }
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
        return decode_dataclass(cls, args, data, headers)
    if issubclass(cls, enum.Enum):
        return cls(data)
    return decode_scalar(cls, data, encoding)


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
        encoding: str | None = f.metadata.get("encode")
        if header is not None:
            if headers is not None and header in headers:
                with contextlib.suppress(TypeError, ValueError, ArithmeticError):
                    kwargs[f.name] = decode_header(hint, headers[header], encoding)
            continue
        key = f.metadata.get("json", f.name)
        if key in data:
            kwargs[f.name] = decode(hint, data[key], encoding=encoding)
    return cls(**kwargs)


def decode_header(tp: object, raw: str, encoding: str | None = None) -> typing.Any:
    """A header's text, ``raw``, decoded as ``tp``.

    It is decoded as a string first, such as a date or an enum value, and else as the JSON value it spells, such as a
    number or a boolean.

    :param tp: The type to decode as.
    :param raw: The text of the header.
    :param encoding: The ``Encoding`` of the value, when it is not written the default way.
    :returns: The decoded value.
    :raises TypeError: When ``raw`` is neither.
    :raises ValueError: When ``raw`` is neither.
    """
    try:
        return decode(tp, raw, encoding=encoding)
    except (TypeError, ValueError, ArithmeticError):
        return decode(
            tp, json.loads(raw, parse_float=decimal.Decimal), encoding=encoding
        )


def decode_encoded(cls: type, data: object, encoding: str) -> object:
    """
    JSON data decoded as ``cls`` from what its ``Encoding`` writes.

    :param cls: The class to decode as.
    :param data: The JSON data.
    :param encoding: The ``Encoding`` of the value.
    :returns: The decoded value.
    :raises TypeError: When ``data`` is not a ``cls`` in that encoding.
    :raises ValueError: When ``encoding`` is not an ``Encoding``, or the text of ``data`` is not a ``cls``.
    """

    number = isinstance(data, int | float | decimal.Decimal) and not isinstance(
        data, bool
    )

    match Encoding(encoding), cls, data:
        case Encoding.STRING, builtins.bool, str() if data.lower() in ("true", "false"):
            return data.lower() == "true"
        case Encoding.STRING, builtins.int, str():
            return int(data)
        case Encoding.STRING, builtins.float, str():
            return float(data)
        case Encoding.STRING, decimal.Decimal, str():
            return decimal.Decimal(data)
        case Encoding.UNIX_TIMESTAMP, datetime.datetime, int() if number:
            return datetime.datetime.fromtimestamp(data, datetime.UTC)
        case Encoding.RFC7231, datetime.datetime, str():
            return email.utils.parsedate_to_datetime(data)
        case Encoding.SECONDS, datetime.timedelta, _ if number:
            return datetime.timedelta(seconds=float(typing.cast(float, data)))
        case Encoding.MILLISECONDS, datetime.timedelta, _ if number:
            return datetime.timedelta(milliseconds=float(typing.cast(float, data)))
        case Encoding.BASE64URL, builtins.bytes, str():
            return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))
        case _:
            raise TypeError(
                f"expected {cls.__name__} encoded as {encoding}, got {data!r}"
            )


def decode_scalar(cls: type, data: object, encoding: str | None = None) -> object:
    # A number or boolean that is encoded as text is still read when the service sends it as itself.
    if encoding is not None and (encoding != Encoding.STRING or isinstance(data, str)):
        return decode_encoded(cls, data, encoding)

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
