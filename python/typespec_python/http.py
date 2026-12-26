"""The runtime of the HTTP clients that typespec-python generates from ``@typespec/http``.

A generated client is a subclass of :class:`AsyncServiceClient`, with one method per operation. Each method passes
its verb, its URL, its return type and its arguments to :meth:`AsyncServiceClient.call`, which encodes the arguments,
sends the request, raises an error response, and decodes a successful one into the return type.
"""

from __future__ import annotations

import base64
import collections.abc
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

import httpx

__all__ = [
    "AsyncServiceClient",
    "Location",
    "Wire",
    "decode",
    "encode_json",
    "encode_text",
]

#: Where an argument goes in a request. ``path`` fills the ``{name}`` placeholder of the URL, ``query`` is a query
#: parameter whose list value is comma-joined, and ``query*`` is one whose list value repeats the parameter. ``header``
#: is a request header. ``body`` is the whole JSON body, and ``field`` is one property of a JSON object body.
type Location = typing.Literal["path", "query", "query*", "header", "body", "field"]

#: The location and wire name of each argument that does not take the default. By default an argument whose name is a
#: ``{name}`` placeholder of the URL is a path parameter, and any other is a query parameter of the same name.
type Wire = collections.abc.Mapping[str, tuple[Location, str]]


@dataclasses.dataclass(kw_only=True, eq=False, repr=False)
class AsyncServiceClient:
    """The base class of every generated async HTTP client.

    Args:
        http_client: The client that sends every request. A client made here is closed by :meth:`aclose`.
        timeout: The timeout of each request, in seconds. ``None`` uses the timeout of ``http_client``.
    """

    http_client: httpx.AsyncClient = dataclasses.field(
        default_factory=httpx.AsyncClient
    )
    timeout: float | None = None

    def service_for(self, url: str) -> type[AsyncServiceClient]:
        """The client class of the service that serves ``url``.

        A generated client answers for its own origin and defers to the next class otherwise. Here no service is
        left, so the lookup fails.
        """
        raise LookupError(f"no service serves {url!r}")

    @staticmethod
    def decode_error(response: httpx.Response) -> Exception:
        """The exception an error response raises. A client whose service declares an ``@error`` model overrides it."""
        return httpx.HTTPStatusError(
            f"{response.status_code} {response.reason_phrase} from {response.request.url}",
            request=response.request,
            response=response,
        )

    @staticmethod
    def decode_error_as(model: type[Exception], response: httpx.Response) -> Exception:
        """An error response decoded as ``model``, or the default error when its body is not one."""
        try:
            return decode(model, _json_of(response))
        except (TypeError, ValueError):
            return AsyncServiceClient.decode_error(response)

    async def call[T](
        self,
        verb: str,
        url: str,
        response_type: type[T],
        method: collections.abc.Callable[..., object],
        values: collections.abc.Mapping[str, object],
        wire: Wire | None = None,
    ) -> T:
        """Send one operation's request and decode its response as ``response_type``.

        Args:
            verb: The HTTP method.
            url: The URL, with a ``{name}`` placeholder for each path parameter.
            response_type: The type a successful response decodes to.
            method: The generated method. Its signature names the arguments.
            values: The method's ``locals()``. An argument that is ``None`` is not sent.
            wire: The location and wire name of each argument that does not take the default.

        Returns:
            The decoded body of a successful response.
        """
        return typing.cast(
            T, await self.call_any(verb, url, response_type, method, values, wire)
        )

    async def call_any(
        self,
        verb: str,
        url: str,
        response_type: object,
        method: collections.abc.Callable[..., object],
        values: collections.abc.Mapping[str, object],
        wire: Wire | None = None,
    ) -> object:
        """:meth:`call` for a response type that is not a class: a union, a ``Literal``, an alias or a new type."""
        params: list[tuple[str, str | float | None]] = []
        headers: dict[str, str] = {}
        fields: dict[str, object] = {}
        body: object = None
        has_body = False
        for name in inspect.signature(method).parameters:
            value = values.get(name)
            if value is None:
                continue
            location, wire_name = _place(name, url, wire)
            match location:
                case "path":
                    url = url.replace(
                        f"{{{wire_name}}}", urllib.parse.quote(_text(value), safe="")
                    )
                case "query":
                    params.append((wire_name, _text(value)))
                case "query*":
                    items = value if isinstance(value, list | tuple) else [value]
                    params.extend((wire_name, encode_text(item)) for item in items)
                case "header":
                    headers[wire_name] = _text(value)
                case "body":
                    body, has_body = encode_json(value), True
                case "field":
                    fields[wire_name] = encode_json(value)
        if fields:
            body, has_body = fields, True
        content: bytes | None = None
        if has_body:
            content = json.dumps(body).encode()
            headers.setdefault("Content-Type", "application/json")
        response = await self.http_client.request(
            verb,
            url,
            params=params,
            headers=headers,
            content=content,
            timeout=httpx.USE_CLIENT_DEFAULT if self.timeout is None else self.timeout,
        )
        if response.is_error:
            raise self.decode_error(response)
        if response_type is type(None) or not response.content:
            return None
        if not _is_json(response):
            if response_type is str:
                return response.text
            if response_type is bytes:
                return response.content
        return decode(response_type, _json_of(response))

    async def aclose(self) -> None:
        """Close ``http_client``."""
        await self.http_client.aclose()

    async def __aenter__(self) -> typing.Self:
        return self

    async def __aexit__(self, *exc_info: object) -> None:
        await self.aclose()


def _place(name: str, url: str, wire: Wire | None) -> tuple[Location, str]:
    """The location and wire name of an argument: from ``wire``, or else the default."""
    if wire is not None and name in wire:
        return wire[name]
    return ("path", name) if f"{{{name}}}" in url else ("query", name)


def _text(value: object) -> str:
    """A path, query or header value: a list is comma-joined, as ``explode: false`` writes it."""
    if isinstance(value, list | tuple):
        return ",".join(encode_text(item) for item in value)
    return encode_text(value)


def encode_text(value: object) -> str:
    """One value as the text of a path, query or header parameter."""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, enum.Enum):
        return encode_text(value.value)
    if isinstance(value, datetime.datetime | datetime.date | datetime.time):
        return value.isoformat()
    if isinstance(value, datetime.timedelta):
        return _duration(value)
    if isinstance(value, bytes):
        return base64.b64encode(value).decode()
    return str(value)


def encode_json(value: object) -> object:
    """A value as JSON data. A dataclass is an object of its fields, without those that are ``None``."""
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        return {
            f.name: encode_json(getattr(value, f.name))
            for f in dataclasses.fields(value)
            if getattr(value, f.name) is not None
        }
    if isinstance(value, enum.Enum):
        return encode_json(value.value)
    if isinstance(value, list | tuple):
        return [encode_json(item) for item in value]
    if isinstance(value, dict):
        return {str(k): encode_json(v) for k, v in value.items()}
    if isinstance(value, decimal.Decimal):
        return float(value)
    if isinstance(
        value,
        datetime.datetime | datetime.date | datetime.time | datetime.timedelta | bytes,
    ):
        return encode_text(value)
    return value


def _duration(value: datetime.timedelta) -> str:
    """An ISO 8601 duration, such as ``P1DT2H3M4.5S``."""
    sign = "-" if value < datetime.timedelta(0) else ""
    value = abs(value)
    hours, rest = divmod(value.seconds, 3600)
    minutes, seconds = divmod(rest, 60)
    second_text = (
        f"{seconds}.{value.microseconds:06d}".rstrip("0").rstrip(".")
        if value.microseconds
        else str(seconds)
    )
    days = f"{value.days}D" if value.days else ""
    time = "".join(
        part
        for part, present in (
            (f"{hours}H", hours),
            (f"{minutes}M", minutes),
            (f"{second_text}S", seconds or value.microseconds),
        )
        if present
    )
    if not days and not time:
        return "PT0S"
    return f"{sign}P{days}{'T' + time if time else ''}"


_DURATION = re.compile(
    r"(?P<sign>-)?P(?:(?P<days>\d+(?:\.\d+)?)D)?"
    r"(?:T(?:(?P<hours>\d+(?:\.\d+)?)H)?(?:(?P<minutes>\d+(?:\.\d+)?)M)?(?:(?P<seconds>\d+(?:\.\d+)?)S)?)?"
)


def _parse_duration(text: str) -> datetime.timedelta:
    """An ISO 8601 duration of days, hours, minutes and seconds."""
    match = _DURATION.fullmatch(text)
    if match is None or text in ("P", "PT", "-P", "-PT"):
        raise ValueError(f"not an ISO 8601 duration: {text!r}")
    parts = {
        k: float(v)
        for k, v in match.groupdict().items()
        if k != "sign" and v is not None
    }
    delta = datetime.timedelta(**parts)
    return -delta if match["sign"] else delta


def _is_json(response: httpx.Response) -> bool:
    media = (
        response.headers.get("content-type", "application/json")
        .split(";")[0]
        .strip()
        .lower()
    )
    return media == "application/json" or media.endswith("+json")


def _json_of(response: httpx.Response) -> object:
    """The JSON body of a response. A number with a fraction is a ``Decimal``, so a ``decimal.Decimal`` is exact."""
    return json.loads(response.content, parse_float=decimal.Decimal)


def _substitute(tp: object, mapping: collections.abc.Mapping[object, object]) -> object:
    """A type with each type parameter in ``mapping`` replaced by its argument."""
    if not mapping:
        return tp
    if isinstance(tp, typing.TypeVar):
        return mapping.get(tp, tp)
    origin = typing.get_origin(tp)
    args = typing.get_args(tp)
    if origin is None or not args:
        return tp
    new_args = tuple(_substitute(a, mapping) for a in args)
    if origin is types.UnionType or origin is typing.Union:
        return functools.reduce(operator.or_, new_args)
    if origin is typing.Literal:
        return tp
    return typing.cast(typing.Any, origin)[new_args]


def _union_args(tp: object) -> tuple[object, ...] | None:
    origin = typing.get_origin(tp)
    return (
        typing.get_args(tp)
        if origin is types.UnionType or origin is typing.Union
        else None
    )


def decode(tp: object, data: object) -> typing.Any:
    """JSON data decoded as ``tp``, a type that the emitter writes. Raises ``TypeError`` when it is not one."""
    if tp is typing.Any or tp is object:
        return data
    if tp is None or tp is type(None):
        if data is None:
            return None
        raise TypeError(f"expected null, got {data!r}")
    if isinstance(tp, typing.TypeAliasType):
        return decode(tp.__value__, data)
    if isinstance(tp, typing.NewType):
        return decode(tp.__supertype__, data)

    members = _union_args(tp)
    if members is not None:
        errors: list[str] = []
        for member in members:
            try:
                return decode(member, data)
            except (TypeError, ValueError) as error:
                errors.append(str(error))
        raise TypeError(f"{data!r} is none of {tp}: {'; '.join(errors)}")

    origin = typing.get_origin(tp)
    args = typing.get_args(tp)
    if isinstance(origin, typing.TypeAliasType):
        return decode(
            _substitute(
                origin.__value__, dict(zip(origin.__type_params__, args, strict=True))
            ),
            data,
        )
    if origin is typing.Literal:
        for value in args:
            literal = value.value if isinstance(value, enum.Enum) else value
            if data == literal and type(data) is type(literal):
                return value
        raise TypeError(f"{data!r} is not one of {args}")
    if origin is list:
        if not isinstance(data, list):
            raise TypeError(f"expected a list, got {data!r}")
        return [decode(args[0], item) for item in data]
    if origin is dict:
        if not isinstance(data, dict):
            raise TypeError(f"expected an object, got {data!r}")
        return {key: decode(args[1], value) for key, value in data.items()}
    if origin is tuple:
        if not isinstance(data, list):
            raise TypeError(f"expected an array, got {data!r}")
        items = () if args == ((),) else args
        if len(items) != len(data):
            raise TypeError(f"expected {len(items)} items, got {data!r}")
        return tuple(
            decode(item, value) for item, value in zip(items, data, strict=True)
        )

    cls = origin if origin is not None else tp
    if not isinstance(cls, type):
        raise TypeError(f"cannot decode {tp!r}")
    if dataclasses.is_dataclass(cls):
        return _decode_dataclass(cls, args, data)
    if issubclass(cls, enum.Enum):
        return cls(data)
    return _decode_scalar(cls, data)


def _decode_dataclass(cls: type, args: tuple[object, ...], data: object) -> object:
    if not isinstance(data, dict):
        raise TypeError(f"expected an object for {cls.__name__}, got {data!r}")
    hints = typing.get_type_hints(cls)
    mapping: dict[object, object] = dict(
        zip(getattr(cls, "__type_params__", ()), args, strict=False)
    )
    kwargs = {
        f.name: decode(_substitute(hints[f.name], mapping), data[f.name])
        for f in dataclasses.fields(typing.cast(typing.Any, cls))
        if f.init and f.name in data
    }
    return cls(**kwargs)


def _decode_scalar(cls: type, data: object) -> object:
    if cls is bool:
        if isinstance(data, bool):
            return data
    elif cls is int:
        if isinstance(data, int) and not isinstance(data, bool):
            return data
    elif cls is float:
        if isinstance(data, int | float | decimal.Decimal) and not isinstance(
            data, bool
        ):
            return float(data)
    elif cls is decimal.Decimal:
        if isinstance(data, int | decimal.Decimal) and not isinstance(data, bool):
            return decimal.Decimal(data)
        if isinstance(data, str):
            return decimal.Decimal(data)
    elif cls is str:
        if isinstance(data, str):
            return data
    elif cls is bytes:
        if isinstance(data, str):
            return base64.b64decode(data)
    elif cls is datetime.datetime:
        if isinstance(data, str):
            return datetime.datetime.fromisoformat(data)
    elif cls is datetime.date:
        if isinstance(data, str):
            return datetime.date.fromisoformat(data)
    elif cls is datetime.time:
        if isinstance(data, str):
            return datetime.time.fromisoformat(data)
    elif cls is datetime.timedelta:
        if isinstance(data, str):
            return _parse_duration(data)
    else:
        raise TypeError(f"cannot decode {cls.__name__}")
    raise TypeError(f"expected {cls.__name__}, got {data!r}")
