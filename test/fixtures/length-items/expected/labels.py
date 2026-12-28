from __future__ import annotations

import builtins
import dataclasses
import typing

__all__ = [
    "Page",
    "Shape",
    "ShapePoint",
    "ShapePolygon",
    "Tag",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Page[T]:
    items: list[T]
    cursor: str

    def __post_init__(self: typing.Self) -> None:
        if builtins.len(self.items) < 1:
            raise builtins.ValueError(
                f"items length must be at least 1, got {builtins.len(self.items)}"
            )
        if builtins.len(self.items) > 50:
            raise builtins.ValueError(
                f"items length must be at most 50, got {builtins.len(self.items)}"
            )
        if builtins.len(self.cursor) < 3:
            raise builtins.ValueError(
                f"cursor length must be at least 3, got {builtins.len(self.cursor)}"
            )


@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapePolygon:
    #: TypeSpec int32: the range is not enforced.
    points: list[int]

    def __post_init__(self: typing.Self) -> None:
        if builtins.len(self.points) < 3:
            raise builtins.ValueError(
                f"points length must be at least 3, got {builtins.len(self.points)}"
            )


@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapePoint:
    #: TypeSpec int32: the range is not enforced.
    x: int


type Shape = ShapePolygon | ShapePoint


@dataclasses.dataclass(frozen=True, kw_only=True)
class Tag:
    #: The text, from 1 to 9 characters.
    label: str
    code: str | None = None
    homepage: str
    colours: list[str]
    notes: list[str] | None = None
    #: TypeSpec int32: the range is not enforced.
    extra: list[int] | None
    a_name_that_is_long_enough_to_wrap_the_length_check_line: str

    def __post_init__(self: typing.Self) -> None:
        if builtins.len(self.label) < 1:
            raise builtins.ValueError(
                f"label length must be at least 1, got {builtins.len(self.label)}"
            )
        if builtins.len(self.label) > 9:
            raise builtins.ValueError(
                f"label length must be at most 9, got {builtins.len(self.label)}"
            )
        if self.code is not None and builtins.len(self.code) < 2:
            raise builtins.ValueError(
                f"code length must be at least 2, got {builtins.len(self.code)}"
            )
        if builtins.len(self.homepage) > 40:
            raise builtins.ValueError(
                f"homepage length must be at most 40, got {builtins.len(self.homepage)}"
            )
        if builtins.len(self.colours) < 1:
            raise builtins.ValueError(
                f"colours length must be at least 1, got {builtins.len(self.colours)}"
            )
        if builtins.len(self.colours) > 3:
            raise builtins.ValueError(
                f"colours length must be at most 3, got {builtins.len(self.colours)}"
            )
        if self.notes is not None and builtins.len(self.notes) < 0:
            raise builtins.ValueError(
                f"notes length must be at least 0, got {builtins.len(self.notes)}"
            )
        if self.extra is not None and builtins.len(self.extra) > 2:
            raise builtins.ValueError(
                f"extra length must be at most 2, got {builtins.len(self.extra)}"
            )
        if (
            builtins.len(self.a_name_that_is_long_enough_to_wrap_the_length_check_line)
            < 1
        ):
            raise builtins.ValueError(
                f"a_name_that_is_long_enough_to_wrap_the_length_check_line length must be at least 1, got {builtins.len(self.a_name_that_is_long_enough_to_wrap_the_length_check_line)}"
            )
        if (
            builtins.len(self.a_name_that_is_long_enough_to_wrap_the_length_check_line)
            > 12
        ):
            raise builtins.ValueError(
                f"a_name_that_is_long_enough_to_wrap_the_length_check_line length must be at most 12, got {builtins.len(self.a_name_that_is_long_enough_to_wrap_the_length_check_line)}"
            )
