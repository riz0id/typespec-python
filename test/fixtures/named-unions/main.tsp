namespace Shapes;

@doc("A shape.")
union Shape {
  @doc("A circle.")
  Circle: {
    radius: float64,
  },

  Square: float64,
  Pair: [int32, string],
}

union Single {
  Only: string,
}
