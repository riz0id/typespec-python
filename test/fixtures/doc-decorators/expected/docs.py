from __future__ import annotations

import dataclasses
import enum
import typing

__all__ = [
    "Colour",
    "Pet",
    "Shape",
    "ShapeCircle",
    "ShapeSquare",
    "Store",
]


class Colour(enum.Enum):
    """A colour.

    Example: Red
    \"RED\"
    """

    #: Red.
    red = "RED"
    blue = "blue"


@dataclasses.dataclass(frozen=True, kw_only=True)
class Pet:
    """A pet, for the store.

    A pet, documented by its doc comment.

    Example:
    {\"name\":\"Fluffy\",\"lives\":9}

    Example: Dog
    A dog example.
    {\"name\":\"Rex\",\"lives\":1}
    """

    #: The name.
    #:
    #: The name of the pet.
    #: It is shown to customers.
    name: str
    #: Example:
    #: 9
    #:
    #: TypeSpec uint8: the range is not enforced.
    lives: int


@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapeCircle:
    radius: float


@dataclasses.dataclass(frozen=True, kw_only=True)
class ShapeSquare:
    value: float


#: A shape.
type Shape = ShapeCircle | ShapeSquare


class Store(typing.Protocol):
    def get(self, id: str) -> Pet:
        """Gets a pet by id.

        Returns:
            The pet with the id.
            It has a name.

        Errors:
            Not found, or the id is malformed.
        """

    def remove(self, id: str) -> None:
        """
        Returns:
            Nothing.
        """
