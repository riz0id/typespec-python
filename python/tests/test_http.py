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


@dataclasses.dataclass(kw_only=True, eq=False, repr=False)
class Client(AsyncServiceClient):
    base_url: str = "https://api.example.com"

    @typing.override
    def service_for(self, url: str) -> type[AsyncServiceClient]:
        return Client if url.startswith(self.base_url) else super().service_for(url)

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
            "GET",
            self.base_url + "/v2/positions",
            Page[Position],
            self.get_positions,
            locals(),
            {"sort_by": ("query", "sortBy")},
        )

    async def get_position(
        self, id: str, *, tag: list[str] | None = None
    ) -> Envelope[Position]:
        return await self.call(
            "GET",
            self.base_url + "/v2/positions/{id}",
            Envelope[Position],
            self.get_position,
            locals(),
            {"tag": ("query*", "tag")},
        )

    async def create(
        self, user: Address, size: decimal.Decimal, *, trace: str | None = None
    ) -> Shape:
        return typing.cast(
            Shape,
            await self.call_any(
                "POST",
                self.base_url + "/v2/positions",
                Shape,
                self.create,
                locals(),
                {
                    "user": ("field", "user"),
                    "size": ("field", "size"),
                    "trace": ("header", "x-trace"),
                },
            ),
        )

    async def delete(self, id: str) -> None:
        await self.call(
            "DELETE",
            self.base_url + "/v2/positions/{id}",
            type(None),
            self.delete,
            locals(),
        )


def client(recorder: Recorder) -> Client:
    return Client(
        http_client=httpx.AsyncClient(transport=httpx.MockTransport(recorder))
    )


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
            self.assertIsNone(await c.delete("1"))

    async def test_error_model(self) -> None:
        recorder = Recorder(status=404, body={"message": "missing"})
        async with client(recorder) as c:
            with self.assertRaises(ApiError) as caught:
                await c.delete("1")
        self.assertEqual(caught.exception.message, "missing")

    async def test_error_without_model_body(self) -> None:
        recorder = Recorder(status=500, body=["unexpected"])
        async with client(recorder) as c:
            with self.assertRaises(httpx.HTTPStatusError):
                await c.delete("1")

    def test_service_for(self) -> None:
        c = Client(base_url="https://other.example.com")
        self.assertIs(c.service_for("https://other.example.com/v2/x"), Client)
        with self.assertRaises(LookupError):
            c.service_for("https://api.example.com/v2/x")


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
