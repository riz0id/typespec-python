"""Tests of `typespec_python.http`, against `httpx.MockTransport`."""

from __future__ import annotations

import dataclasses
import datetime
import decimal
import enum
import json
import typing
import unittest

import httpx

from typespec_python.http import AsyncServiceClient, decode, encode_text
from typespec_python.verbs import Verbs

Address = typing.NewType("Address", str)


class Status(enum.Enum):
    OPEN = "open"
    CLOSED = "closed"


@dataclasses.dataclass(frozen=True, kw_only=True)
class Position:
    user: Address
    size: decimal.Decimal
    status: Status
    note: str | None = None


@dataclasses.dataclass(frozen=True, kw_only=True)
class Envelope[T]:
    data: T


@dataclasses.dataclass(frozen=True, kw_only=True)
class Pagination:
    next_cursor: str | None = None


@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[T]:
    items: list[T]
    pagination: Pagination


@dataclasses.dataclass(eq=False, kw_only=True)
class ApiError(Exception):
    message: str


type Shape = int | str


class Recorder:
    """A transport that records each request and answers with a fixed response."""

    def __init__(
        self,
        status: int = 200,
        body: object = None,
        content_type: str = "application/json",
    ) -> None:
        self.requests: list[httpx.Request] = []
        self.status = status
        self.body = body
        self.content_type = content_type

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        content = b"" if self.body is None else json.dumps(self.body).encode()
        return httpx.Response(
            self.status, content=content, headers={"content-type": self.content_type}
        )


@dataclasses.dataclass(init=False, kw_only=True, eq=False, repr=False)
class Client(AsyncServiceClient):
    api_url: str = "https://api.example.com"

    @typing.override
    def service_for(self, url: str) -> type[AsyncServiceClient]:
        return Client if url.startswith(self.api_url) else super().service_for(url)

    @staticmethod
    @typing.override
    def decode_error(response: httpx.Response) -> Exception:
        return AsyncServiceClient.decode_error_as(ApiError, response)

    async def get_positions(
        self,
        *,
        user: Address | None = None,
        condition: list[str] | None = None,
        status: Status | None = None,
        include_archived: bool | None = None,
        sort_by: str | None = None,
    ) -> Page[Position]:
        return await self.call(
            verb=Verbs.GET,
            url=self.api_url + "/v2/positions",
            response_type=Page[Position],
            method=self.get_positions,
            values=locals(),
            wire={"sort_by": ("query", "sortBy")},
        )

    async def get_position(
        self, id: str, *, tag: list[str] | None = None
    ) -> Envelope[Position]:
        return await self.call(
            verb=Verbs.GET,
            url=self.api_url + "/v2/positions/{id}",
            response_type=Envelope[Position],
            method=self.get_position,
            values=locals(),
            wire={"tag": ("query*", "tag")},
        )

    async def create(
        self, user: Address, size: decimal.Decimal, *, trace: str | None = None
    ) -> Shape:
        return typing.cast(
            Shape,
            await self.call(
                verb=Verbs.POST,
                url=self.api_url + "/v2/positions",
                response_type=Shape,
                method=self.create,
                values=locals(),
                wire={
                    "user": ("field", "user"),
                    "size": ("field", "size"),
                    "trace": ("header", "x-trace"),
                },
            ),
        )

    async def delete_position(self, id: str) -> None:
        await self.call(
            verb=Verbs.DELETE,
            url=self.api_url + "/v2/positions/{id}",
            response_type=type(None),
            method=self.delete_position,
            values=locals(),
        )


def client(recorder: Recorder) -> Client:
    return Client(transport=httpx.MockTransport(recorder))


POSITION = {"user": "0xabc", "size": 1.25, "status": "open"}


class TestRequests(unittest.IsolatedAsyncioTestCase):
    async def test_query_encoding(self) -> None:
        recorder = Recorder(
            body={"items": [POSITION], "pagination": {"next_cursor": "c2"}}
        )
        async with client(recorder) as c:
            page = await c.get_positions(
                user=Address("0xabc"),
                condition=["a", "b"],
                status=Status.OPEN,
                include_archived=False,
                sort_by="size",
            )
        url = recorder.requests[0].url
        self.assertEqual(url.path, "/v2/positions")
        self.assertEqual(
            list(url.params.multi_items()),
            [
                ("user", "0xabc"),
                ("condition", "a,b"),
                ("status", "open"),
                ("include_archived", "false"),
                ("sortBy", "size"),
            ],
        )
        self.assertEqual(page.pagination.next_cursor, "c2")
        self.assertEqual(
            page.items[0],
            Position(
                user=Address("0xabc"), size=decimal.Decimal("1.25"), status=Status.OPEN
            ),
        )

    async def test_none_is_not_sent(self) -> None:
        recorder = Recorder(body={"items": [], "pagination": {}})
        async with client(recorder) as c:
            await c.get_positions()
        self.assertEqual(
            str(recorder.requests[0].url), "https://api.example.com/v2/positions"
        )

    async def test_path_and_exploded_query(self) -> None:
        recorder = Recorder(body={"data": POSITION})
        async with client(recorder) as c:
            envelope = await c.get_position("a/b", tag=["x", "y"])
        request = recorder.requests[0]
        self.assertEqual(request.url.raw_path, b"/v2/positions/a%2Fb?tag=x&tag=y")
        self.assertEqual(envelope.data.status, Status.OPEN)

    async def test_body_fields_and_header(self) -> None:
        recorder = Recorder(body="made")
        async with client(recorder) as c:
            result = await c.create(
                Address("0xabc"), decimal.Decimal("2.5"), trace="t1"
            )
        request = recorder.requests[0]
        self.assertEqual(request.method, "POST")
        self.assertEqual(json.loads(request.content), {"user": "0xabc", "size": 2.5})
        self.assertEqual(request.headers["x-trace"], "t1")
        self.assertEqual(request.headers["content-type"], "application/json")
        self.assertEqual(result, "made")

    async def test_no_content(self) -> None:
        recorder = Recorder(status=204)
        async with client(recorder) as c:
            self.assertIsNone(await c.delete_position("1"))

    async def test_error_model(self) -> None:
        recorder = Recorder(status=404, body={"message": "missing"})
        async with client(recorder) as c:
            with self.assertRaises(ApiError) as caught:
                await c.delete_position("1")
        self.assertEqual(caught.exception.message, "missing")

    async def test_error_without_model_body(self) -> None:
        recorder = Recorder(status=500, body=["unexpected"])
        async with client(recorder) as c:
            with self.assertRaises(httpx.HTTPStatusError):
                await c.delete_position("1")

    def test_service_for(self) -> None:
        c = Client()
        c.api_url = "https://other.example.com"
        self.assertIs(c.service_for("https://other.example.com/v2/x"), Client)
        with self.assertRaises(LookupError):
            c.service_for("https://api.example.com/v2/x")


@dataclasses.dataclass(eq=False, kw_only=True)
class OtherError(Exception):
    reason: str
    retry_after: int | None = dataclasses.field(
        default=None,
        metadata={"header": "Retry-After"},
    )


@dataclasses.dataclass(frozen=True, kw_only=True)
class Order:
    token_id: str = dataclasses.field(metadata={"json": "tokenId"})
    order_type: str | None = dataclasses.field(
        default=None,
        metadata={"json": "orderType"},
    )


@dataclasses.dataclass(init=False, kw_only=True, eq=False, repr=False)
class OtherClient(AsyncServiceClient):
    other_url: str = "https://other.example.com"

    @typing.override
    def service_for(self, url: str) -> type[AsyncServiceClient]:
        return (
            OtherClient if url.startswith(self.other_url) else super().service_for(url)
        )

    @staticmethod
    @typing.override
    def decode_error(response: httpx.Response) -> Exception:
        return AsyncServiceClient.decode_error_as(OtherError, response)

    async def get_order(self, id: str) -> Order:
        return await self.call(
            verb=Verbs.GET,
            url=self.other_url + "/orders/{id}",
            response_type=Order,
            method=self.get_order,
            values=locals(),
        )

    async def post_order(self, order: Order) -> Order:
        return await self.call(
            verb=Verbs.POST,
            url=self.other_url + "/orders",
            response_type=Order,
            method=self.post_order,
            values=locals(),
            wire={"order": ("body", "order")},
            auth="KeyAuth",
        )

    async def get_books(self, ids: list[str]) -> list[str]:
        return await self.call(
            verb=Verbs.POST,
            url=self.other_url + "/books",
            response_type=list[str],
            method=self.get_books,
            values=locals(),
            wire={"ids": ("body", "ids")},
        )


@dataclasses.dataclass(init=False, kw_only=True, eq=False, repr=False)
class Combined(Client, OtherClient):
    pass


class KeyAuth(httpx.Auth):
    def auth_flow(
        self, request: httpx.Request
    ) -> typing.Generator[httpx.Request, httpx.Response]:
        request.headers["x-key"] = "secret"
        yield request


@dataclasses.dataclass(init=False, kw_only=True, eq=False, repr=False)
class Hooked(OtherClient):
    sent: list[tuple[str, bool]]

    def __init__(self, *, transport: httpx.AsyncBaseTransport | None = None) -> None:
        super().__init__(transport=transport)
        self.sent = []

    @typing.override
    def auth_for(self, scheme: str) -> httpx.Auth:
        if scheme != "KeyAuth":
            return super().auth_for(scheme)
        return KeyAuth()

    @typing.override
    async def send(
        self, request: httpx.Request, **kwargs: typing.Any
    ) -> httpx.Response:
        self.sent.append((request.method, isinstance(kwargs.get("auth"), httpx.Auth)))
        return await super().send(request, **kwargs)


class Router:
    """A transport that answers each host with its own response, and records the requests."""

    def __init__(self, answers: dict[str, tuple[int, object, dict[str, str]]]) -> None:
        self.requests: list[httpx.Request] = []
        self.answers = answers

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        status, body, headers = self.answers[request.url.host]
        return httpx.Response(
            status,
            content=json.dumps(body).encode(),
            headers={"content-type": "application/json", **headers},
        )


def mock(handler: Recorder | Router) -> httpx.MockTransport:
    return httpx.MockTransport(handler)


class TestHooks(unittest.IsolatedAsyncioTestCase):
    async def test_combined_client_raises_each_services_error(self) -> None:
        router = Router(
            {
                "api.example.com": (404, {"message": "missing"}, {}),
                "other.example.com": (429, {"reason": "slow down"}, {}),
            }
        )
        async with Combined(transport=mock(router)) as c:
            with self.assertRaises(ApiError):
                await c.delete_position("1")
            with self.assertRaises(OtherError):
                await c.get_order("1")

    async def test_error_note_and_header_field(self) -> None:
        router = Router(
            {"other.example.com": (429, {"reason": "slow"}, {"Retry-After": "7"})}
        )
        async with OtherClient(transport=mock(router)) as c:
            with self.assertRaises(OtherError) as caught:
                await c.get_order("1")
        self.assertEqual(caught.exception.retry_after, 7)
        self.assertEqual(
            caught.exception.__notes__,
            ["GET https://other.example.com/orders/1 -> 429"],
        )

    async def test_malformed_header_field_keeps_its_default(self) -> None:
        router = Router(
            {"other.example.com": (429, {"reason": "slow"}, {"Retry-After": "soon"})}
        )
        async with OtherClient(transport=mock(router)) as c:
            with self.assertRaises(OtherError) as caught:
                await c.get_order("1")
        self.assertIsNone(caught.exception.retry_after)

    async def test_default_error_has_a_note(self) -> None:
        recorder = Recorder(status=500, body=["unexpected"])
        async with client(recorder) as c:
            with self.assertRaises(httpx.HTTPStatusError) as caught:
                await c.delete_position("1")
        self.assertEqual(
            caught.exception.__notes__,
            ["DELETE https://api.example.com/v2/positions/1 -> 500"],
        )

    async def test_send_sees_idempotency_and_auth(self) -> None:
        router = Router({"other.example.com": (200, {"tokenId": "t"}, {})})
        async with Hooked(transport=mock(router)) as c:
            await c.get_order("1")
            await c.post_order(Order(token_id="t"))
        router.answers["other.example.com"] = (200, ["b"], {})
        async with Hooked(transport=mock(router)) as d:
            await d.get_books(["1"])
        self.assertEqual(c.sent, [("GET", False), ("POST", True)])
        self.assertEqual(d.sent, [("POST", False)])
        self.assertNotIn("x-key", router.requests[0].headers)
        self.assertEqual(router.requests[1].headers["x-key"], "secret")
        self.assertNotIn("x-key", router.requests[2].headers)

    async def test_operation_with_auth_needs_credentials(self) -> None:
        router = Router({"other.example.com": (200, {"tokenId": "t"}, {})})
        async with OtherClient(transport=mock(router)) as c:
            with self.assertRaises(LookupError):
                await c.post_order(Order(token_id="t"))
        self.assertEqual(router.requests, [])

    async def test_json_names_round_trip(self) -> None:
        router = Router(
            {"other.example.com": (200, {"tokenId": "t", "orderType": "GTC"}, {})}
        )
        async with Hooked(transport=mock(router)) as c:
            order = await c.post_order(Order(token_id="t"))
        self.assertEqual(json.loads(router.requests[0].content), {"tokenId": "t"})
        self.assertEqual(order, Order(token_id="t", order_type="GTC"))


class TestDecode(unittest.TestCase):
    def test_scalars(self) -> None:
        self.assertEqual(decode(float, 1), 1.0)
        self.assertEqual(
            decode(decimal.Decimal, decimal.Decimal("0.1")), decimal.Decimal("0.1")
        )
        self.assertEqual(decode(datetime.date, "2024-01-02"), datetime.date(2024, 1, 2))
        self.assertEqual(
            decode(datetime.datetime, "2024-01-02T03:04:05Z"),
            datetime.datetime(2024, 1, 2, 3, 4, 5, tzinfo=datetime.UTC),
        )
        self.assertEqual(
            decode(datetime.timedelta, "P1DT2H3.5S"),
            datetime.timedelta(days=1, hours=2, seconds=3.5),
        )
        with self.assertRaises(TypeError):
            decode(int, True)

    def test_unions_literals_and_aliases(self) -> None:
        self.assertEqual(decode(Shape, "a"), "a")
        self.assertEqual(decode(int | None, None), None)
        self.assertEqual(decode(typing.Literal["a", "b"], "b"), "b")
        self.assertEqual(decode(typing.Literal[Status.OPEN], "open"), Status.OPEN)
        with self.assertRaises(TypeError):
            decode(typing.Literal["a"], "c")

    def test_generic_dataclass(self) -> None:
        self.assertEqual(
            decode(Envelope[list[int]], {"data": [1, 2]}), Envelope(data=[1, 2])
        )
        self.assertEqual(decode(tuple[int, str], [1, "a"]), (1, "a"))
        self.assertEqual(decode(dict[str, Address], {"k": "v"}), {"k": "v"})

    def test_encode_text(self) -> None:
        self.assertEqual(
            encode_text(datetime.timedelta(hours=1, minutes=30)), "PT1H30M"
        )
        self.assertEqual(encode_text(datetime.timedelta(0)), "PT0S")
        self.assertEqual(encode_text(True), "true")


if __name__ == "__main__":
    unittest.main()
