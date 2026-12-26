import "@typespec/http";

using Http;

@service(#{ title: "Clock" })
@server("https://clock.example.com", "The clock service's origin.")
namespace Clock;

/** Seconds since the Unix epoch. Every value of this type is a number on the wire. */
@encode(DateTimeKnownEncoding.unixTimestamp, int64)
scalar UnixSeconds extends utcDateTime;

/** An order. The service writes most of its numbers as text. */
model Order {
  /** A number written as text, such as `"12.5"`. */
  @encode(string)
  price: decimal;

  /** Unix seconds, as text. `0` for no expiry. */
  @encode(string)
  expiration: int64;

  @encode(string)
  active: boolean;

  /** The scalar's encoding, with a JSON name. */
  @encodedName("application/json", "createdAt")
  created_at: UnixSeconds;

  /** The encoding reaches an optional value. */
  closed_at?: UnixSeconds;

  /** The encoding reaches each item. */
  fills: UnixSeconds[];

  @encode(DateTimeKnownEncoding.rfc7231)
  modified: utcDateTime;

  @encode(DurationKnownEncoding.seconds, int32)
  ttl: duration;

  @encode(DurationKnownEncoding.milliseconds, float64)
  lag: duration;

  @encode(BytesKnownEncoding.base64url)
  key: bytes;

  /** The default encodings need no metadata. */
  @encode(DateTimeKnownEncoding.rfc3339)
  opened: utcDateTime;

  @encode(DurationKnownEncoding.ISO8601)
  window: duration;

  @encode(BytesKnownEncoding.base64)
  digest: bytes;
}

/** What the service answers when a request fails. */
@error
model ClockError {
  error: string;

  /** How long to wait before retrying, from the `Retry-After` header. */
  @header("Retry-After")
  @encode(DurationKnownEncoding.seconds, int32)
  retry_after?: duration;
}

@python_name("AsyncClockClient")
interface ClockApi {
  /** The response body takes the scalar's encoding. */
  @route("/time")
  @get
  get_time(): UnixSeconds | ClockError;

  /** A query parameter takes the scalar's encoding, and one takes its own. */
  @route("/orders")
  @get
  get_orders(@query since?: UnixSeconds, @query @encode(string) limit?: int32): Order[] | ClockError;

  @route("/orders")
  @post
  post_order(@body order: Order): Order | ClockError;
}
