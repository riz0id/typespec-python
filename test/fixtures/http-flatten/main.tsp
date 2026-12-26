import "@typespec/http";

using Http;

@service(#{ title: "Rows" })
@server("https://rows.example.com", "The row service's origin.")
namespace Rows;

/** The bounds of a column. A bound that is not set is not sent. */
@flatten
model Interval<T> {
  gt?: T;
  gte?: T;
  lt?: T;
  lte?: T;
}

/** A copy made with `is` is flattened as its source is. */
model DateRange is Interval<plainDate>;

/** A price filter, written with `:` between the parameter's name and the field's. */
@flatten(":")
model PriceFilter {
  /** A field is named as JSON names it. */
  @encodedName("application/json", "atLeast")
  at_least?: decimal;

  /** A field keeps its own encoding. */
  @encode(string)
  exact?: boolean;

  /** A list is comma-joined. */
  tags?: string[];
}

model Row {
  id: string;

  /** In a body the model is nested JSON, as any other. */
  listed?: Interval<plainDate>;
}

interface RowApi {
  /** Rows by their date, score, settlement and price. */
  @get
  @route("/rows")
  get_rows(
    /** The dates themselves, or their bounds: `date.gte=2026-12-01`. */
    @query
    date?: plainDate[] | Interval<plainDate>,

    @query
    score?: Interval<int32>,

    @query("settled")
    settled_on?: DateRange,

    @query
    price?: PriceFilter,
  ): Row[];
}
