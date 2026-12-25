from __future__ import annotations

import typing

__all__ = [
    "PetId",
    "TagId",
]


#: The id of a pet.
PetId = typing.NewType("PetId", str)


TagId = typing.NewType("TagId", PetId)
