from __future__ import annotations

import decimal
import typing
import unittest

import httpx

import data


class TestAsyncDataClient(unittest.IsolatedAsyncioTestCase):
    class Client(data.AsyncDataClient):
        """The client with empty credentials, which send a request as it is."""

        @typing.override
        def auth_for(self: typing.Self, scheme: str) -> httpx.Auth:
            return httpx.Auth()

    async def test_get_positions_1(self: typing.Self) -> None:
        """A wallet's open positions.

        The first page, which names the next one.
        """
        requests: list[httpx.Request] = []

        def answer(request: httpx.Request) -> httpx.Response:
            requests.append(request)
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "user": "0xabc",
                            "conditionId": "0x01",
                            "size": 2.5,
                            "status": "open",
                        },
                    ],
                    "pagination": {"next_cursor": "p2"},
                },
            )

        client = self.Client(transport=httpx.MockTransport(answer))
        async with client:
            result = await client.get_positions(
                user=data.Address("0xabc"), status=data.PositionStatus.open, limit=2
            )

        self.assertEqual(requests[0].method, "GET")
        self.assertRegex(requests[0].url.path, "/v2/positions$")
        self.assertEqual(
            result,
            data.Page[data.Position](
                items=[
                    data.Position(
                        user=data.Address("0xabc"),
                        condition_id="0x01",
                        size=decimal.Decimal("2.5"),
                        status=data.PositionStatus.open,
                    ),
                ],
                pagination=data.Pagination(next_cursor="p2"),
            ),
        )

    async def test_get_positions_2(self: typing.Self) -> None:
        requests: list[httpx.Request] = []

        def answer(request: httpx.Request) -> httpx.Response:
            requests.append(request)
            return httpx.Response(200, json={"items": [], "pagination": {}})

        client = self.Client(transport=httpx.MockTransport(answer))
        async with client:
            result = await client.get_positions()

        self.assertEqual(requests[0].method, "GET")
        self.assertRegex(requests[0].url.path, "/v2/positions$")
        self.assertEqual(
            result, data.Page[data.Position](items=[], pagination=data.Pagination())
        )

    async def test_get_position_1(self: typing.Self) -> None:
        requests: list[httpx.Request] = []

        def answer(request: httpx.Request) -> httpx.Response:
            requests.append(request)
            return httpx.Response(
                200,
                json={
                    "user": "0xabc",
                    "conditionId": "0x01",
                    "size": 10,
                    "status": "closed",
                    "note": "settled",
                },
            )

        client = self.Client(transport=httpx.MockTransport(answer))
        async with client:
            result = await client.get_position(id="p1", tag=["a", "b"], sort_by="size")

        self.assertEqual(requests[0].method, "GET")
        self.assertRegex(requests[0].url.path, "/v2/positions/.+$")
        self.assertEqual(
            result,
            data.Position(
                user=data.Address("0xabc"),
                condition_id="0x01",
                size=decimal.Decimal(10),
                status=data.PositionStatus.closed,
                note="settled",
            ),
        )

    async def test_create_position_1(self: typing.Self) -> None:
        requests: list[httpx.Request] = []

        def answer(request: httpx.Request) -> httpx.Response:
            requests.append(request)
            return httpx.Response(
                200,
                json={
                    "user": "0xabc",
                    "conditionId": "0x02",
                    "size": 1.5,
                    "status": "open",
                },
            )

        client = self.Client(transport=httpx.MockTransport(answer))
        async with client:
            result = await client.create_position(
                request_id="r1", user=data.Address("0xabc"), size=decimal.Decimal("1.5")
            )

        self.assertEqual(requests[0].method, "POST")
        self.assertRegex(requests[0].url.path, "/v2/positions$")
        self.assertEqual(
            result,
            data.Position(
                user=data.Address("0xabc"),
                condition_id="0x02",
                size=decimal.Decimal("1.5"),
                status=data.PositionStatus.open,
            ),
        )

    async def test_delete_position_1(self: typing.Self) -> None:
        requests: list[httpx.Request] = []

        def answer(request: httpx.Request) -> httpx.Response:
            requests.append(request)
            return httpx.Response(200)

        client = self.Client(transport=httpx.MockTransport(answer))
        async with client:
            await client.delete_position(id="p1")

        self.assertEqual(requests[0].method, "DELETE")
        self.assertRegex(requests[0].url.path, "/v2/positions/.+$")
