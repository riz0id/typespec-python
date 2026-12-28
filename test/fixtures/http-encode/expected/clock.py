from __future__ import annotations

import builtins
import dataclasses
import datetime
import decimal
import typing

import httpx
import typespec_python.http
import typespec_python.verbs

__all__ = [
    "AsyncClockClient",
    "ClockError",
    "Order",
    "UnixSeconds",
]


@dataclasses.dataclass(eq=False, kw_only=True)
class ClockError(builtins.Exception):
    """What the service answers when a request fails."""

    error: str
    #: How long to wait before retrying, from the `Retry-After` header.
    #:
    #: Lossy: ISO durations with months or years cannot be represented.
    retry_after: datetime.timedelta | None = dataclasses.field(
        default=None, metadata={"header": "Retry-After", "encode": "seconds"}
    )

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


#: Seconds since the Unix epoch. Every value of this type is a number on the wire.
UnixSeconds = typing.NewType("UnixSeconds", datetime.datetime)


@dataclasses.dataclass(frozen=True, kw_only=True)
class Order:
    """An order. The service writes most of its numbers as text."""

    #: A number written as text, such as `"12.5"`.
    price: decimal.Decimal = dataclasses.field(metadata={"encode": "string"})
    #: Unix seconds, as text. `0` for no expiry.
    #:
    #: TypeSpec int64: the range is not enforced.
    expiration: int = dataclasses.field(metadata={"encode": "string"})
    active: bool = dataclasses.field(metadata={"encode": "string"})
    #: The scalar's encoding, with a JSON name.
    created_at: UnixSeconds = dataclasses.field(
        metadata={"json": "createdAt", "encode": "unixTimestamp"}
    )
    #: The encoding reaches an optional value.
    closed_at: UnixSeconds | None = dataclasses.field(
        default=None, metadata={"encode": "unixTimestamp"}
    )
    #: The encoding reaches each item.
    fills: list[UnixSeconds] = dataclasses.field(metadata={"encode": "unixTimestamp"})
    modified: datetime.datetime = dataclasses.field(metadata={"encode": "rfc7231"})
    #: Lossy: ISO durations with months or years cannot be represented.
    ttl: datetime.timedelta = dataclasses.field(metadata={"encode": "seconds"})
    #: Lossy: ISO durations with months or years cannot be represented.
    lag: datetime.timedelta = dataclasses.field(metadata={"encode": "milliseconds"})
    key: bytes = dataclasses.field(metadata={"encode": "base64url"})
    #: The default encodings need no metadata.
    opened: datetime.datetime
    #: Lossy: ISO durations with months or years cannot be represented.
    window: datetime.timedelta
    digest: bytes


@dataclasses.dataclass(init=False, kw_only=True, eq=False, repr=False)
class AsyncClockClient(typespec_python.http.AsyncServiceClient):
    #: The clock service's origin.
    clock_url: str = "https://clock.example.com"

    @typing.override
    def service_for(
        self: typing.Self, url: str
    ) -> type[typespec_python.http.AsyncServiceClient]:
        return (
            AsyncClockClient
            if typespec_python.http.within(url, self.clock_url)
            else super().service_for(url)
        )

    @staticmethod
    @typing.override
    def decode_error(response: httpx.Response) -> Exception:
        return typespec_python.http.AsyncServiceClient.decode_error_as(
            ClockError, response
        )

    async def get_time(self: typing.Self) -> UnixSeconds:
        """The response body takes the scalar's encoding.

        ``GET /time``
        """
        return typing.cast(
            UnixSeconds,
            await self.call(
                typespec_python.verbs.Verbs.GET,
                self.clock_url + "/time",
                UnixSeconds,
                self.get_time,
                locals(),
                encoding="unixTimestamp",
            ),
        )

    async def get_orders(
        self: typing.Self, *, since: UnixSeconds | None = None, limit: int | None = None
    ) -> list[Order]:
        """A query parameter takes the scalar's encoding, and one takes its own.

        ``GET /orders``

        limit: TypeSpec int32: the range is not enforced.
        """
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.clock_url + "/orders",
            list[Order],
            self.get_orders,
            locals(),
            {
                "since": (
                    typespec_python.http.Location.QUERY,
                    "since",
                    "unixTimestamp",
                ),
                "limit": (typespec_python.http.Location.QUERY, "limit", "string"),
            },
        )

    async def post_order(self: typing.Self, order: Order) -> Order:
        """``POST /orders``"""
        return await self.call(
            typespec_python.verbs.Verbs.POST,
            self.clock_url + "/orders",
            Order,
            self.post_order,
            locals(),
            {"order": (typespec_python.http.Location.BODY, "order")},
        )
