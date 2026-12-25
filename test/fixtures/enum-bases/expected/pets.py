from __future__ import annotations

import enum

__all__ = [
    "Access",
    "Bit",
    "Colour",
    "Level",
    "Mode",
    "Plain",
    "Right",
]


class Access(enum.Flag):
    """Spreads the bits and adds a composite member."""

    read = 1
    write = 2
    all = 3


class Bit(enum.Enum):
    read = 1
    write = 2


class Colour(enum.StrEnum):
    """Members equal their string values."""

    #: The red one.
    red = "RED"
    blue = "blue"


class Level(enum.IntEnum):
    """Members with no value are `enum.auto()`, counting from 1."""

    low = 1
    high = 2
    middle = enum.auto()


class Mode(enum.IntFlag):
    read = 1
    write = 2
    execute = 4


class Plain(enum.Enum):
    """Members are plain `Enum` members, the default base."""

    red = "red"
    blue = "BLUE"


class Right(enum.Flag):
    """Members with no value are `enum.auto()`, the next power of two."""

    view = enum.auto()
    edit = enum.auto()
    admin = 8
