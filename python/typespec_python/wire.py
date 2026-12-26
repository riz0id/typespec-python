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
import json
import operator
import re
import types
import typing
from collections.abc import Mapping

import httpx

from typespec_python.encoding import Encoding

__all__: list[str] = [
    "decode",
    "decode_header",
    "encode_json",
    "encode_text",
]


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
