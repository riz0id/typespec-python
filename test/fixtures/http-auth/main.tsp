import "@typespec/http";

using Http;

/** An exchange with public and signed endpoints. */
@service(#{ title: "Exchange" })
@server("https://api.exchange.example.com", "The exchange's origin.")
namespace Exchange;

/** The exchange's HMAC signature, sent in the `x-signature` header. */
model SignatureAuth is ApiKeyAuth<ApiKeyLocation.header, "x-signature">;

model Order {
  id: string;
  size: float64;
}

/** Every endpoint is signed unless it says otherwise. */
@route("/v1")
@useAuth(SignatureAuth)
@python_name("AsyncExchangeClient")
interface ExchangeApi {
  /** The server's clock, which needs no signature. */
  @route("/time")
  @get
  @useAuth(NoAuth)
  get_time(): int64;

  @route("/orders/{id}")
  @get
  get_order(@path id: string): Order;

  @route("/orders")
  @post
  post_order(@body order: Order): Order;

  /** A bearer token, for the account endpoints. */
  @route("/account")
  @get
  @useAuth(BearerAuth)
  get_account(): string;
}
