namespace Pets;

enum Colour {
  red,
  blue,
}

model Size {
  width: integer;
  height?: integer;
}

@python_dataclass(Python.Mutability.Mutable)
model Box {
  size: Size = #{ width: 2 };
}

model Shelf {
  tags: string[] = #["a", "b"];
  empty: string[] = #[];
  labels: Record<string> = #{ top: "x" };
  size: Size = #{ width: 1 };
  colours: Colour[] = #[Colour.red];
  prices: decimal[] = #[1.5];

  @secret
  tokens: string[] = #["t"];
}
