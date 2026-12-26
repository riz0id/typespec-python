import "@typespec/http";

using Http;

@service(#{ title: "Orders" })
@server("https://orders.example.com", "The orders service's origin.")
namespace Orders;

/** An order. The service names most fields in camelCase. */
model Order {
  @encodedName("application/json", "tokenId")
  token_id: string;

  @encodedName("application/json", "makerAmount")
  maker_amount: string;

  /** Renamed in Python, so its JSON name is its TypeSpec name. */
  @python_name("kind")
  orderType?: string;

  size: float64;
}

/** What the service answers when a request fails. */
@error
model OrderError {
  error: string;

  /** Seconds to wait before retrying, from the `Retry-After` header. */
  @header("Retry-After")
  retry_after_seconds?: int32;
}

@python_name("AsyncOrdersClient")
interface OrdersApi {
  @route("/order")
  @post
  post_order(@body order: Order): Order | OrderError;

  @route("/orders")
  @get
  get_orders(@query("tokenId") token_id?: string): Order[] | OrderError;

  /** Its wire entry is too long for one line, so it wraps. */
  @route("/orders/search")
  @get
  search_orders(
    @query(#{ name: "makerAddressFilter", explode: true })
    makers?: string[],
  ): Order[] | OrderError;
}
