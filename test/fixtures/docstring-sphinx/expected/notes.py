from __future__ import annotations

import builtins
import dataclasses
import typing

import httpx
import typespec_python.http
import typespec_python.verbs

__all__ = [
    "AsyncNotesClient",
    "Note",
    "NoteError",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Note:
    id: str
    text: str


@dataclasses.dataclass(eq=False, kw_only=True)
class NoteError(builtins.Exception):
    message: str

    def __str__(self: typing.Self) -> str:
        return builtins.repr(self)

    def __reduce__(self: typing.Self) -> tuple[object, ...]:
        return (type(self).__new__, (type(self),), self.__dict__)


@dataclasses.dataclass(init=False, kw_only=True, eq=False, repr=False)
class AsyncNotesClient(typespec_python.http.AsyncServiceClient):
    """A client of the notes service."""

    #: The notes service's origin.
    notes_url: str = "https://notes.example.com"

    @typing.override
    def service_for(
        self: typing.Self, url: str
    ) -> type[typespec_python.http.AsyncServiceClient]:
        return (
            AsyncNotesClient
            if typespec_python.http.within(url, self.notes_url)
            else super().service_for(url)
        )

    @staticmethod
    @typing.override
    def decode_error(response: httpx.Response) -> Exception:
        return typespec_python.http.AsyncServiceClient.decode_error_as(
            NoteError, response
        )

    async def find_notes(
        self: typing.Self, *, text: str | None = None, limit: int | None = None
    ) -> list[Note]:
        """Find notes.

        ``GET /notes``

        :param text: Text the notes must contain.
        :param limit: At most this many notes.
            The server caps it at 100.
        :returns: The notes that match.
        :raises NoteError: When the query is malformed.

        limit: TypeSpec int32: the range is not enforced.
        """
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.notes_url + "/notes",
            list[Note],
            self.find_notes,
            locals(),
        )

    async def get_note(self: typing.Self, id: str) -> Note:
        """Read one note.

        ``GET /notes/{id}``
        """
        return await self.call(
            typespec_python.verbs.Verbs.GET,
            self.notes_url + "/notes/{id}",
            Note,
            self.get_note,
            locals(),
        )
