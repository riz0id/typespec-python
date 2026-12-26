from enum import StrEnum

__all__: list[str] = ["Location"]


class Location(StrEnum):
    """Where an argument goes in a request.

    ``path`` fills the ``{name}`` placeholder of the URL, ``query`` is a query parameter whose list value is
    comma-joined, and ``query*`` is one whose list value repeats the parameter. ``query.`` is a dataclass whose fields
    are each a query parameter named ``<name><separator><field>``, such as ``date.gte``; any other value there is a
    plain ``query``. ``header`` is a request header. ``body`` is the whole JSON body, and ``field`` is one property of a
    JSON object body.
    """

    PATH = "path"
    QUERY = "query"
    QUERY_EXPLODE = "query*"
    QUERY_FLATTEN = "query."
    HEADER = "header"
    BODY = "body"
    FIELD = "field"
