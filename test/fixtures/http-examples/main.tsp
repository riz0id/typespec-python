import "@typespec/http";

using Http;

/** The Data API: positions of a wallet. */
@service(#{ title: "Data API" })
@server("https://data.example.com/api", "The Data API's origin.")
namespace Data;

/** A wallet address. */
scalar Address extends string;

enum PositionStatus {
  open,
  closed,
}

model Position {
  user: Address;

  @encodedName("application/json", "conditionId")
  condition_id: string;

  size: decimal;
  status: PositionStatus;
  note?: string;
}

model Pagination {
  next_cursor?: string;
}

model Page<T> {
  items: T[];
  pagination: Pagination;
}

/** What the API answers when a request fails. */
@error
model DataError {
  error: string;
}

/** The key of a wallet's owner, sent in the `x-api-key` header. */
model KeyAuth is ApiKeyAuth<ApiKeyLocation.header, "x-api-key">;

/** An async client of the Data API. */
@route("/v2")
@python_name("AsyncDataClient")
interface DataApi {
  /** List positions. */
  @opExample(
    #{
      parameters: #{ user: "0xabc", status: PositionStatus.open, limit: 2 },
      returnType: #{
        items: #[#{ user: "0xabc", condition_id: "0x01", size: 2.5, status: PositionStatus.open }],
        pagination: #{ next_cursor: "p2" },
      },
    },
    #{ title: "A wallet's open positions.", description: "The first page, which names the next one." }
  )
  @opExample(#{ returnType: #{ items: #[], pagination: #{} } })
  @route("/positions")
  @get
  get_positions(@query user?: Address, @query status?: PositionStatus, @query limit?: int32):
    | Page<Position>
    | DataError;

  @opExample(#{
    parameters: #{ id: "p1", tag: #["a", "b"], sort_by: "size" },
    returnType: #{ user: "0xabc", condition_id: "0x01", size: 10, status: PositionStatus.closed, note: "settled" },
  })
  @route("/positions/{id}")
  @get
  get_position(@path id: string, @query(#{ explode: true }) tag?: string[], @query("sortBy") sort_by?: string):
    | Position
    | DataError;

  /** Open a position. */
  @opExample(#{
    parameters: #{ request_id: "r1", user: "0xabc", size: 1.5 },
    returnType: #{ user: "0xabc", condition_id: "0x02", size: 1.5, status: PositionStatus.open },
  })
  @route("/positions")
  @post
  @useAuth(KeyAuth)
  create_position(@header("x-request-id") request_id?: string, user: Address, size: decimal): Position | DataError;

  @opExample(#{ parameters: #{ id: "p1" } })
  @route("/positions/{id}")
  @delete
  delete_position(@path id: string): void | DataError;

  /** An example of the error, which is not a test. */
  @opExample(#{ returnType: #{ error: "down" } })
  @route("/status")
  @get
  get_status(): PositionStatus | DataError;
}
