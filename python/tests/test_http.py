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

from typespec_python.http import AsyncServiceClient, Location, within
from typespec_python.ratelimit import RateLimit, RateLimiter
from typespec_python.verbs import Verbs
from typespec_python.wire import decode, decode_header, encode_json, encode_text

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


@dataclasses.dataclass(frozen=True, kw_only=True)
class Interval[T]:
    gt: T | None = None
    gte: T | None = None
    lt: T | None = None
    lte: T | None = None


@dataclasses.dataclass(frozen=True, kw_only=True)
class Bounds:
    at_least: decimal.Decimal | None = dataclasses.field(
        default=None, metadata={"json": "atLeast", "encode": "string"}
    )
    since: datetime.datetime | None = dataclasses.field(
        default=None, metadata={"encode": "unixTimestamp"}
    )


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
        return Client if within(url, self.api_url) else super().service_for(url)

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
            wire={"sort_by": (Location.QUERY, "sortBy")},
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
            wire={"tag": (Location.QUERY_EXPLODE, "tag")},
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
                    "user": (Location.FIELD, "user"),
                    "size": (Location.FIELD, "size"),
                    "trace": (Location.HEADER, "x-trace"),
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

    async def count(self) -> int:
        return await self.call(
            verb=Verbs.GET,
            url=f"{self.api_url}/v2/count",
            response_type=int,
            method=self.count,
            values=locals(),
        )

    async def get_time(
        self, *, since: datetime.datetime | None = None
    ) -> datetime.datetime:
        return await self.call(
            verb=Verbs.GET,
            url=self.api_url + "/v2/time",
            response_type=datetime.datetime,
            method=self.get_time,
            values=locals(),
            wire={"since": (Location.QUERY, "since", "unixTimestamp")},
            encoding="unixTimestamp",
        )

    async def get_rows(
        self,
        *,
        date: list[datetime.date] | Interval[datetime.date] | None = None,
        price: Bounds | None = None,
    ) -> None:
        await self.call(
            verb=Verbs.GET,
            url=self.api_url + "/v2/rows",
            response_type=type(None),
            method=self.get_rows,
            values=locals(),
            wire={
                "date": (Location.QUERY_FLATTEN, "date", None, "."),
                "price": (Location.QUERY_FLATTEN, "px", None, ":"),
            },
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

    async def test_encoded_query_and_return_value(self) -> None:
        recorder = Recorder(body=1700000100)
        async with client(recorder) as c:
            now = await c.get_time(since=EPOCH_PLUS)
        self.assertEqual(str(recorder.requests[0].url.params), "since=1700000000")
        self.assertEqual(now, EPOCH_PLUS + datetime.timedelta(seconds=100))

    async def test_flattened_query_writes_each_field(self) -> None:
        recorder = Recorder()
        async with client(recorder) as c:
            await c.get_rows(
                date=Interval(
                    lt=datetime.date(2027, 1, 1), gte=datetime.date(2026, 12, 1)
                )
            )
        self.assertEqual(
            str(recorder.requests[0].url.params),
            "date.gte=2026-12-01&date.lt=2027-01-01",
        )

    async def test_flattened_query_of_a_plain_value_is_a_query(self) -> None:
        recorder = Recorder()
        async with client(recorder) as c:
            await c.get_rows(
                date=[datetime.date(2026, 12, 11), datetime.date(2026, 12, 12)]
            )
        self.assertEqual(
            recorder.requests[0].url.params.multi_items(),
            [("date", "2026-12-11,2026-12-12")],
        )

    async def test_flattened_query_reads_field_metadata_and_separator(self) -> None:
        recorder = Recorder()
        async with client(recorder) as c:
            await c.get_rows(
                price=Bounds(at_least=decimal.Decimal("1.50"), since=EPOCH_PLUS)
            )
        self.assertEqual(
            recorder.requests[0].url.params.multi_items(),
            [("px:atLeast", "1.50"), ("px:since", "1700000000")],
        )

    def test_service_for(self) -> None:
        c = Client()
        c.api_url = "https://other.example.com"
        self.assertIs(c.service_for("https://other.example.com/v2/x"), Client)
        with self.assertRaises(LookupError):
            c.service_for("https://api.example.com/v2/x")
        with self.assertRaises(LookupError):
            c.service_for("https://other.example.com2/x")

    def test_within(self) -> None:
        base = "https://api.example.com/v1"
        self.assertTrue(within(base, base))
        self.assertTrue(within(base + "/x", base))
        self.assertFalse(within("https://api.example.com/v10/x", base))
        self.assertFalse(
            within("https://api.example.com2/x", "https://api.example.com")
        )

    async def test_text_body_that_is_json_is_decoded(self) -> None:
        recorder = Recorder(body=42, content_type="text/plain")
        async with client(recorder) as c:
            self.assertEqual(await c.count(), 42)

    async def test_text_body_that_is_not_json_is_a_type_error(self) -> None:
        def answer(request: httpx.Request) -> httpx.Response:
            return httpx.Response(
                200, content=b"hello", headers={"content-type": "text/plain"}
            )

        async with Client(transport=httpx.MockTransport(answer)) as c:
            with self.assertRaisesRegex(TypeError, "text/plain.*int"):
                await c.count()


EPOCH_PLUS = datetime.datetime(2023, 11, 14, 22, 13, 20, tzinfo=datetime.UTC)


@dataclasses.dataclass(frozen=True, kw_only=True)
class Encoded:
    """One field per ``Encoding``, as the emitter writes them."""

    price: decimal.Decimal = dataclasses.field(metadata={"encode": "string"})
    expiration: int = dataclasses.field(metadata={"encode": "string"})
    active: bool = dataclasses.field(metadata={"encode": "string"})
    created: datetime.datetime = dataclasses.field(
        metadata={"json": "createdAt", "encode": "unixTimestamp"}
    )
    modified: datetime.datetime = dataclasses.field(metadata={"encode": "rfc7231"})
    ttl: datetime.timedelta = dataclasses.field(metadata={"encode": "seconds"})
    lag: datetime.timedelta = dataclasses.field(metadata={"encode": "milliseconds"})
    key: bytes = dataclasses.field(metadata={"encode": "base64url"})
    closed: datetime.datetime | None = dataclasses.field(
        default=None, metadata={"encode": "unixTimestamp"}
    )
    fills: list[datetime.datetime] = dataclasses.field(
        default_factory=list, metadata={"encode": "unixTimestamp"}
    )


ENCODED_JSON: dict[str, object] = {
    "price": "12.5",
    "expiration": "0",
    "active": "true",
    "createdAt": 1700000000,
    "modified": "Tue, 14 Nov 2023 22:13:20 GMT",
    "ttl": 7,
    "lag": 1500,
    "key": "-_8",
    "fills": [1700000000],
}

ENCODED = Encoded(
    price=decimal.Decimal("12.5"),
    expiration=0,
    active=True,
    created=EPOCH_PLUS,
    modified=EPOCH_PLUS,
    ttl=datetime.timedelta(seconds=7),
    lag=datetime.timedelta(seconds=1.5),
    key=b"\xfb\xff",
    fills=[EPOCH_PLUS],
)


@dataclasses.dataclass(eq=False, kw_only=True)
class SlowError(Exception):
    reason: str
    retry_after: datetime.timedelta | None = dataclasses.field(
        default=None,
        metadata={"header": "Retry-After", "encode": "seconds"},
    )


@dataclasses.dataclass(eq=False, kw_only=True)
class OtherError(Exception):
    reason: str
    retry_after: int | None = dataclasses.field(
        default=None,
        metadata={"header": "Retry-After"},
    )


type OtherErrorAlias = OtherError

OtherErrorId = typing.NewType("OtherErrorId", OtherError)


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
        return OtherClient if within(url, self.other_url) else super().service_for(url)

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
            wire={"order": (Location.BODY, "order")},
            auth="KeyAuth",
        )

    async def get_books(self, ids: list[str]) -> list[str]:
        return await self.call(
            verb=Verbs.POST,
            url=self.other_url + "/books",
            response_type=list[str],
            method=self.get_books,
            values=locals(),
            wire={"ids": (Location.BODY, "ids")},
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


class Waits:
    """A clock that stays at zero, and a sleep that records its delay and does not wait."""

    def __init__(self) -> None:
        self.slept: list[float] = []

    def clock(self) -> float:
        return 0.0

    async def sleep(self, seconds: float) -> None:
        self.slept.append(seconds)

    def limiter(self, limit: int, seconds: float) -> RateLimiter:
        return RateLimiter(
            limits=[RateLimit(limit, per=datetime.timedelta(seconds=seconds))],
            clock=self.clock,
            sleep=self.sleep,
        )


class TestRateLimiting(unittest.IsolatedAsyncioTestCase):
    async def test_a_client_has_no_limiter_unless_it_is_given_one(self) -> None:
        recorder = Recorder(body=1)
        async with client(recorder) as c:
            self.assertIsNone(c.rate_limiter)
            for _ in range(3):
                await c.count()
        self.assertEqual(len(recorder.requests), 3)
        self.assertEqual([f.name for f in dataclasses.fields(Client)], ["api_url"])

    async def test_requests_wait_for_the_limiter(self) -> None:
        waits = Waits()
        recorder = Recorder(body=1)
        limiter = waits.limiter(2, 10)
        async with Client(transport=mock(recorder), rate_limiter=limiter) as c:
            for _ in range(3):
                await c.count()
        self.assertEqual(waits.slept, [10.0])
        self.assertEqual(len(recorder.requests), 3)

    async def test_a_limiter_can_be_assigned_after_construction(self) -> None:
        waits = Waits()
        recorder = Recorder(body=1)
        async with client(recorder) as c:
            c.rate_limiter = waits.limiter(1, 5)
            await c.count()
            await c.count()
        self.assertEqual(waits.slept, [5.0])

    async def test_a_request_is_signed_after_the_wait(self) -> None:
        waits = Waits()
        waited: list[int] = []

        class Sign(httpx.Auth):
            def auth_flow(
                self, request: httpx.Request
            ) -> typing.Generator[httpx.Request, httpx.Response]:
                waited.append(len(waits.slept))
                yield request

        recorder = Recorder(body=1)
        async with client(recorder) as c:
            c.auth = Sign()
            c.rate_limiter = waits.limiter(1, 5)
            await c.count()
            await c.count()
        self.assertEqual(waited, [0, 1])

    async def test_the_services_of_a_combined_client_share_the_limiter(self) -> None:
        waits = Waits()
        router = Router(
            {
                "api.example.com": (200, 1, {}),
                "other.example.com": (200, {"tokenId": "t"}, {}),
            }
        )
        limiter = waits.limiter(1, 10)
        async with Combined(transport=mock(router), rate_limiter=limiter) as c:
            await c.count()
            await c.get_order("1")
        self.assertEqual(waits.slept, [10.0])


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

    def test_headers_reach_a_dataclass_through_a_union_alias_or_new_type(self) -> None:
        data = {"reason": "slow"}
        headers = {"Retry-After": "7"}
        for tp in (OtherError | Order, OtherErrorAlias, OtherErrorId):
            with self.subTest(tp=tp):
                self.assertEqual(decode(tp, data, headers=headers).retry_after, 7)

    def test_each_encoding_round_trips(self) -> None:
        self.assertEqual(decode(Encoded, ENCODED_JSON), ENCODED)
        self.assertEqual(encode_json(ENCODED), ENCODED_JSON)

    def test_encoded_optional_field(self) -> None:
        decoded = decode(Encoded, {**ENCODED_JSON, "closed": 1700000000})
        self.assertEqual(decoded.closed, EPOCH_PLUS)
        self.assertEqual(decode(Encoded, {**ENCODED_JSON, "closed": None}).closed, None)
        self.assertEqual(encode_json(decoded.closed, "unixTimestamp"), 1700000000)

    def test_string_encoding_is_lenient_on_input(self) -> None:
        self.assertIs(decode(bool, "True", encoding="string"), True)
        self.assertIs(decode(bool, "FALSE", encoding="string"), False)
        self.assertEqual(decode(int, 5, encoding="string"), 5)
        with self.assertRaises(ValueError):
            decode(int, "five", encoding="string")
        with self.assertRaises(TypeError):
            decode(bool, "yes", encoding="string")

    def test_encoding_of_the_wrong_kind_of_value(self) -> None:
        with self.assertRaises(TypeError):
            decode(datetime.datetime, "2024-01-02T03:04:05Z", encoding="unixTimestamp")
        with self.assertRaises(TypeError):
            decode(datetime.timedelta, True, encoding="seconds")
        with self.assertRaises(TypeError):
            encode_json("text", "seconds")
        with self.assertRaises(ValueError):
            decode(int, "1", encoding="unknown")

    def test_fractional_seconds_and_padded_base64url(self) -> None:
        half = datetime.timedelta(seconds=0.5)
        self.assertEqual(encode_json(half, "seconds"), 0.5)
        self.assertEqual(decode(datetime.timedelta, 0.5, encoding="seconds"), half)
        self.assertEqual(decode(bytes, "-_8=", encoding="base64url"), b"\xfb\xff")

    def test_header_field_with_an_encoding(self) -> None:
        error = decode(SlowError, {"reason": "slow"}, headers={"Retry-After": "7"})
        self.assertEqual(error.retry_after, datetime.timedelta(seconds=7))
        self.assertEqual(
            decode_header(datetime.datetime, "1700000000", "unixTimestamp"), EPOCH_PLUS
        )

    def test_datetime_text(self) -> None:
        self.assertEqual(encode_text(EPOCH_PLUS), "2023-11-14T22:13:20Z")
        offset = datetime.timezone(datetime.timedelta(hours=2))
        self.assertEqual(
            encode_text(EPOCH_PLUS.astimezone(offset)), "2023-11-15T00:13:20+02:00"
        )
        self.assertEqual(encode_json([EPOCH_PLUS]), ["2023-11-14T22:13:20Z"])
        self.assertEqual(encode_text(EPOCH_PLUS, "unixTimestamp"), "1700000000")
        for encoding in (None, "unixTimestamp", "rfc7231"):
            with self.subTest(encoding=encoding), self.assertRaises(ValueError):
                encode_text(datetime.datetime(2024, 1, 2), encoding)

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
