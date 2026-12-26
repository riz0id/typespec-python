import "@typespec/http";

using Http;

/** The Data API: positions and portfolio values. */
@service(#{ title: "Data API" })
@server("https://data-api.polymarket.com/", "The Data API's origin.")
namespace Data;

/** A wallet address. */
scalar Address extends string;

/** The id of a market condition. */
scalar ConditionId extends string;

/** Seconds since the Unix epoch. */
scalar UnixSeconds extends int64;

enum PositionStatus {
  open,
  closed,
}

model Position {
  user: Address;
  condition: ConditionId;
  size: float64;
  status: PositionStatus;
}

model Pagination {
  next_cursor?: string;
}

model Page<T> {
  items: T[];
  pagination: Pagination;
}

model Envelope<T> {
  data: T;
}

model PortfolioValue {
  user: Address;
  value: float64;
}

/** What the API answers when a request fails. */
@error
model DataError {
  error: string;
}

/** An async client of the Data API. */
@route("/v2")
@python_name("AsyncDataClient")
interface DataApi {
  /** List positions. Needs `user`, `condition`, or both. */
  @route("/positions")
  @get
  get_positions(
    /** The wallet whose positions to list. */
    @query user?: Address,

    /** At most 20 conditions. */
    @query condition?: ConditionId[],

    @query status?: PositionStatus,
    @query filter_amount?: float64,
    @query start?: UnixSeconds,
    @query limit?: int32,

    /** The `pagination.next_cursor` of the previous page. */
    @query cursor?: string,
  ): Page<Position> | DataError;

  /** The value of a wallet's positions. */
  @route("/value")
  @get
  get_value(@query user: Address, @query condition?: ConditionId[]): Envelope<PortfolioValue> | DataError;

  @route("/positions/{id}")
  @get
  get_position(@path id: string, @query(#{ explode: true }) tag?: string[], @query("sortBy") sort_by?: string):
    | Envelope<Position>
    | DataError;

  /** Open a position. */
  @route("/positions")
  @post
  create_position(@header("x-request-id") request_id?: string, user: Address, size: float64): Position | DataError;

  @route("/positions/{id}")
  @delete
  delete_position(@path id: string): void | DataError;

  @route("/status")
  @get
  get_status(): PositionStatus | DataError;

  @route("/summary")
  @get
  get_summary(): PortfolioValue | Address | DataError;
}
