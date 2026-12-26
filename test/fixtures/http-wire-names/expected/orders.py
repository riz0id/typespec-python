from __future__ import annotations

import builtins
import dataclasses
import typing

import httpx
import typespec_python.http
import typespec_python.verbs

__all__ = [
    "AsyncOrdersClient",
    "Order",
    "OrderError",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Order:
    """An order. The service names most fields in camelCase."""

    token_id: str = dataclasses.field(metadata={"json": "tokenId"})
    maker_amount: str = dataclasses.field(metadata={"json": "makerAmount"})
    #: Renamed in Python, so its JSON name is its TypeSpec name.
    kind: str | None = dataclasses.field(default=None, metadata={"json": "orderType"})
    size: float


@dataclasses.dataclass(eq=False, kw_only=True)
class OrderError(builtins.Exception):
    """What the service answers when a request fails."""

    error: str
    #: Seconds to wait before retrying, from the `Retry-After` header.
    #:
    #: TypeSpec int32: the range is not enforced.
    retry_after_seconds: int | None = dataclasses.field(
        default=None, metadata={"header": "Retry-After"}
    )

    def __str__(self) -> str:
        return builtins.repr(self)

    def __reduce__(self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(init=False, kw_only=True, eq=False, repr=False)
class AsyncOrdersClient(typespec_python.http.AsyncServiceClient):
    #: The orders service's origin.
    orders_url: str = "https://orders.example.com"

    @typing.override
    def service_for(self, url: str) -> type[typespec_python.http.AsyncServiceClient]:
        return (
            AsyncOrdersClient
            if url.startswith(self.orders_url)
            else super().service_for(url)
        )

    @staticmethod
    @typing.override
    def decode_error(response: httpx.Response) -> Exception:
        return typespec_python.http.AsyncServiceClient.decode_error_as(
            OrderError, response
        )

    async def post_order(self, order: Order) -> Order:
        """``POST /order``"""
        return await self.call(
            typespec_python.verbs.Verbs.POST,
            self.orders_url + "/order",
            Order,
            self.post_order,
            locals(),
            {"order": ("body", "order")},
        )

    async def get_orders(self, *, token_id: str | None = None) -> list[Order]:
        """``GET /orders``"""
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.orders_url + "/orders",
            list[Order],
            self.get_orders,
            locals(),
            {"token_id": ("query", "tokenId")},
        )
