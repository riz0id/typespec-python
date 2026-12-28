from __future__ import annotations

import typing

import notes

__all__ = [
    "NoteStore",
]


class NoteStore(typing.Protocol):
    def put(self: typing.Self, note: notes.Note) -> notes.Note:
        """Store a note.

        :returns: The stored note.
        :raises: When the store is full.
        """
