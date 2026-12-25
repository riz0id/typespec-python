namespace Pets;

model Nil {}

model Point {
  @doc("The point value")
  point: int32;
}

model Vector2 {
  @doc("The X-coordinate.")
  x: int32;

  @doc("The Y-coordinate.")
  y?: float64;
}
