from __future__ import annotations

import dataclasses
import datetime
import decimal
import typing

import typespec_python.http
import typespec_python.verbs

__all__ = [
    "DateRange",
    "Interval",
    "PriceFilter",
    "Row",
    "RowApi",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class DateRange:
    """A copy made with `is` is flattened as its source is."""

    gt: datetime.date | None = None
    gte: datetime.date | None = None
    lt: datetime.date | None = None
    lte: datetime.date | None = None


@dataclasses.dataclass(frozen=True, kw_only=True)
class Interval[T]:
    """The bounds of a column. A bound that is not set is not sent."""

    gt: T | None = None
    gte: T | None = None
    lt: T | None = None
    lte: T | None = None


@dataclasses.dataclass(frozen=True, kw_only=True)
class PriceFilter:
    """A price filter, written with `:` between the parameter's name and the field's."""

    #: A field is named as JSON names it.
    at_least: decimal.Decimal | None = dataclasses.field(
        default=None, metadata={"json": "atLeast"}
    )
    #: A field keeps its own encoding.
    exact: bool | None = dataclasses.field(default=None, metadata={"encode": "string"})
    #: A list is comma-joined.
    tags: list[str] | None = None


@dataclasses.dataclass(frozen=True, kw_only=True)
class Row:
    id: str
    #: In a body the model is nested JSON, as any other.
    listed: Interval[datetime.date] | None = None


@dataclasses.dataclass(init=False, kw_only=True, eq=False, repr=False)
class RowApi(typespec_python.http.AsyncServiceClient):
    #: The row service's origin.
    row_url: str = "https://rows.example.com"

    @typing.override
    def service_for(
        self: typing.Self, url: str
    ) -> type[typespec_python.http.AsyncServiceClient]:
        return (
            RowApi
            if typespec_python.http.within(url, self.row_url)
            else super().service_for(url)
        )

    async def get_rows(
        self: typing.Self,
        *,
        date: list[datetime.date] | Interval[datetime.date] | None = None,
        score: Interval[int] | None = None,
        settled_on: DateRange | None = None,
        price: PriceFilter | None = None,
    ) -> list[Row]:
        """Rows by their date, score, settlement and price.

        ``GET /rows``

        :param date: The dates themselves, or their bounds: `date.gte=2026-12-01`.

        score: TypeSpec int32: the range is not enforced.
        """
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.row_url + "/rows",
            list[Row],
            self.get_rows,
            locals(),
            {
                "date": (
                    typespec_python.http.Location.QUERY_FLATTEN,
                    "date",
                    None,
                    ".",
                ),
                "score": (
                    typespec_python.http.Location.QUERY_FLATTEN,
                    "score",
                    None,
                    ".",
                ),
                "settled_on": (
                    typespec_python.http.Location.QUERY_FLATTEN,
                    "settled",
                    None,
                    ".",
                ),
                "price": (
                    typespec_python.http.Location.QUERY_FLATTEN,
                    "price",
                    None,
                    ":",
                ),
            },
        )
