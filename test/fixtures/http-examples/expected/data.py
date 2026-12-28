from __future__ import annotations

import builtins
import dataclasses
import decimal
import enum
import typing

import httpx
import typespec_python.http
import typespec_python.verbs

__all__ = [
    "Address",
    "AsyncDataClient",
    "DataError",
    "Page",
    "Pagination",
    "Position",
    "PositionStatus",
]


#: A wallet address.
Address = typing.NewType("Address", str)


@dataclasses.dataclass(eq=False, kw_only=True)
class DataError(builtins.Exception):
    """What the API answers when a request fails."""

    error: str

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(frozen=True, kw_only=True)
class Pagination:
    next_cursor: str | None = None


class PositionStatus(enum.Enum):
    open = "open"
    closed = "closed"


@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[T]:
    items: list[T]
    pagination: Pagination


@dataclasses.dataclass(frozen=True, kw_only=True)
class Position:
    user: Address
    condition_id: str = dataclasses.field(metadata={"json": "conditionId"})
    size: decimal.Decimal
    status: PositionStatus
    note: str | None = None


@dataclasses.dataclass(init=False, kw_only=True, eq=False, repr=False)
class AsyncDataClient(typespec_python.http.AsyncServiceClient):
    """An async client of the Data API."""

    #: The Data API's origin.
    data_url: str = "https://data.example.com/api"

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
        status: PositionStatus | None = None,
        limit: int | None = None,
    ) -> Page[Position]:
        """List positions.

        ``GET /v2/positions``

        limit: TypeSpec int32: the range is not enforced.
        """
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.data_url + "/v2/positions",
            Page[Position],
            self.get_positions,
            locals(),
        )

    async def get_position(
        self: typing.Self,
        id: str,
        *,
        tag: list[str] | None = None,
        sort_by: str | None = None,
    ) -> Position:
        """``GET /v2/positions/{id}``"""
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.data_url + "/v2/positions/{id}",
            Position,
            self.get_position,
            locals(),
            {
                "tag": (typespec_python.http.Location.QUERY_EXPLODE, "tag"),
                "sort_by": (typespec_python.http.Location.QUERY, "sortBy"),
            },
        )

    async def create_position(
        self: typing.Self,
        *,
        request_id: str | None = None,
        user: Address,
        size: decimal.Decimal,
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
            auth="KeyAuth",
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
        """An example of the error, which is not a test.

        ``GET /v2/status``
        """
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.data_url + "/v2/status",
            PositionStatus,
            self.get_status,
            locals(),
        )
