from __future__ import annotations

import dataclasses
import typing

import typespec_python.http
import typespec_python.verbs

__all__ = [
    "AsyncExchangeClient",
    "Order",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Order:
    id: str
    size: float


@dataclasses.dataclass(init=False, kw_only=True, eq=False, repr=False)
class AsyncExchangeClient(typespec_python.http.AsyncServiceClient):
    """Every endpoint is signed unless it says otherwise."""

    #: The exchange's origin.
    exchange_url: str = "https://api.exchange.example.com"

    @typing.override
    def service_for(
        self: typing.Self, url: str
    ) -> type[typespec_python.http.AsyncServiceClient]:
        return (
            AsyncExchangeClient
            if typespec_python.http.within(url, self.exchange_url)
            else super().service_for(url)
        )

    async def get_time(self: typing.Self) -> int:
        """The server's clock, which needs no signature.

        ``GET /v1/time``

        returns: TypeSpec int64: the range is not enforced.
        """
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.exchange_url + "/v1/time",
            int,
            self.get_time,
            locals(),
        )

    async def get_order(self: typing.Self, id: str) -> Order:
        """``GET /v1/orders/{id}``"""
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.exchange_url + "/v1/orders/{id}",
            Order,
            self.get_order,
            locals(),
            auth="SignatureAuth",
        )

    async def post_order(self: typing.Self, order: Order) -> Order:
        """``POST /v1/orders``"""
        return await self.call(
            typespec_python.verbs.Verbs.POST,
            self.exchange_url + "/v1/orders",
            Order,
            self.post_order,
            locals(),
            {"order": (typespec_python.http.Location.BODY, "order")},
            auth="SignatureAuth",
        )

    async def get_account(self: typing.Self) -> str:
        """A bearer token, for the account endpoints.

        ``GET /v1/account``
        """
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.exchange_url + "/v1/account",
            str,
            self.get_account,
            locals(),
            auth="BearerAuth",
        )
