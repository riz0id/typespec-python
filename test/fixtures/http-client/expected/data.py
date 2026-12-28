from __future__ import annotations

import builtins
import dataclasses
import enum
import typing

import httpx
import typespec_python.http
import typespec_python.verbs

__all__ = [
    "Address",
    "AsyncDataClient",
    "ConditionId",
    "DataError",
    "Envelope",
    "Page",
    "Pagination",
    "PortfolioValue",
    "Position",
    "PositionStatus",
    "UnixSeconds",
]


#: A wallet address.
Address = typing.NewType("Address", str)


#: The id of a market condition.
ConditionId = typing.NewType("ConditionId", str)


@dataclasses.dataclass(eq=False, kw_only=True)
class DataError(builtins.Exception):
    """What the API answers when a request fails."""

    error: str

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(frozen=True, kw_only=True)
class Envelope[T]:
    data: T


@dataclasses.dataclass(frozen=True, kw_only=True)
class Pagination:
    next_cursor: str | None = None


class PositionStatus(enum.Enum):
    open = "open"
    closed = "closed"


#: Seconds since the Unix epoch.
#:
#: TypeSpec int64: the range is not enforced.
UnixSeconds = typing.NewType("UnixSeconds", int)


@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[T]:
    items: list[T]
    pagination: Pagination


@dataclasses.dataclass(frozen=True, kw_only=True)
class PortfolioValue:
    user: Address
    value: float


@dataclasses.dataclass(frozen=True, kw_only=True)
class Position:
    user: Address
    condition: ConditionId
    size: float
    status: PositionStatus


@dataclasses.dataclass(init=False, kw_only=True, eq=False, repr=False)
class AsyncDataClient(typespec_python.http.AsyncServiceClient):
    """An async client of the Data API."""

    #: The Data API's origin.
    data_url: str = "https://data-api.polymarket.com"

    @typing.override
    def service_for(
        self: typing.Self, url: str
    ) -> type[typespec_python.http.AsyncServiceClient]:
        return (
            AsyncDataClient
            if typespec_python.http.within(url, self.data_url)
            else super().service_for(url)
        )

    @staticmethod
    @typing.override
    def decode_error(response: httpx.Response) -> Exception:
        return typespec_python.http.AsyncServiceClient.decode_error_as(
            DataError, response
        )

    async def get_positions(
        self: typing.Self,
        *,
        user: Address | None = None,
        condition: list[ConditionId] | None = None,
        status: PositionStatus | None = None,
        filter_amount: float | None = None,
        start: UnixSeconds | None = None,
        limit: int | None = None,
        cursor: str | None = None,
    ) -> Page[Position]:
        """List positions. Needs `user`, `condition`, or both.

        ``GET /v2/positions``

        :param user: The wallet whose positions to list.
        :param condition: At most 20 conditions.
        :param cursor: The `pagination.next_cursor` of the previous page.

        limit: TypeSpec int32: the range is not enforced.
        """
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.data_url + "/v2/positions",
            Page[Position],
            self.get_positions,
            locals(),
        )

    async def get_value(
        self: typing.Self, user: Address, *, condition: list[ConditionId] | None = None
    ) -> Envelope[PortfolioValue]:
        """The value of a wallet's positions.

        ``GET /v2/value``
        """
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.data_url + "/v2/value",
            Envelope[PortfolioValue],
            self.get_value,
            locals(),
        )

    async def get_position(
        self: typing.Self,
        id: str,
        *,
        tag: list[str] | None = None,
        sort_by: str | None = None,
    ) -> Envelope[Position]:
        """``GET /v2/positions/{id}``"""
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.data_url + "/v2/positions/{id}",
            Envelope[Position],
            self.get_position,
            locals(),
            {
                "tag": (typespec_python.http.Location.QUERY_EXPLODE, "tag"),
                "sort_by": (typespec_python.http.Location.QUERY, "sortBy"),
            },
        )

    async def create_position(
        self: typing.Self, *, request_id: str | None = None, user: Address, size: float
    ) -> Position:
        """Open a position.

        ``POST /v2/positions``
        """
        return await self.call(
            typespec_python.verbs.Verbs.POST,
            self.data_url + "/v2/positions",
            Position,
            self.create_position,
            locals(),
            {
                "request_id": (typespec_python.http.Location.HEADER, "x-request-id"),
                "user": (typespec_python.http.Location.FIELD, "user"),
                "size": (typespec_python.http.Location.FIELD, "size"),
            },
        )

    async def delete_position(self: typing.Self, id: str) -> None:
        """``DELETE /v2/positions/{id}``"""
        await self.call(
            typespec_python.verbs.Verbs.DELETE,
            self.data_url + "/v2/positions/{id}",
            type(None),
            self.delete_position,
            locals(),
        )

    async def get_status(self: typing.Self) -> PositionStatus:
        """``GET /v2/status``"""
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.data_url + "/v2/status",
            PositionStatus,
            self.get_status,
            locals(),
        )

    async def get_summary(self: typing.Self) -> PortfolioValue | Address:
        """``GET /v2/summary``"""
        return typing.cast(
            PortfolioValue | Address,
            await self.call(
                typespec_python.verbs.Verbs.GET,
                self.data_url + "/v2/summary",
                PortfolioValue | Address,
                self.get_summary,
                locals(),
            ),
        )
