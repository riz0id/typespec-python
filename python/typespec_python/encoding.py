from enum import StrEnum

__all__: list[str] = ["Encoding"]


class Encoding(StrEnum):
    """How a value is written on the wire when it is not written the default way, as TypeSpec's ``@encode`` declares.

    ``string`` is a number or a boolean written as text, such as ``"12.5"``. ``unixTimestamp`` is a date and time as a
    whole number of seconds since the Unix epoch, and ``rfc7231`` is one as an HTTP date. ``seconds`` and
    ``milliseconds`` are a duration as a number. ``base64url`` is bytes in the URL-safe base64 alphabet.

    A generated dataclass names the encoding of a field in the field's metadata, under ``"encode"``.
    """

    STRING = "string"
    UNIX_TIMESTAMP = "unixTimestamp"
    RFC7231 = "rfc7231"
    SECONDS = "seconds"
    MILLISECONDS = "milliseconds"
    BASE64URL = "base64url"
