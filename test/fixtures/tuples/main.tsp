namespace Pets;

model Dog {
  name: string;
}

/** A point on the map. */
alias Point = [float64, float64];

model Walk {
  /** Where the walk starts. */
  start: [float64, float64];

  finish?: [float64, float64];
  dog: [Dog, int32];
  legs: [string, [int32, int32]][];
  nothing: [];
  pair: [int32, string] | null;
  either: [int32] | string;
  tag: ["a" | "b", decimal];
  origin: [int32, int32] = #[0, 0];
  single: [string] = #["only"];
  none: [] = #[];
  price?: [decimal, string] = #[1.5, "GBP"];
  nested: [string, string[]] = #["a", #["b"]];
  point: Point;
}

interface Tracker {
  locate(dog: Dog): [float64, float64];
  move(to: [float64, float64]): void;
}
