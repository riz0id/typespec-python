namespace Pets;

enum Colour {
  red,
  blue,
}

/** A page with a string key. */
model Page<K extends valueof string, N extends valueof int32 = 3> {
  name: string;
}

model Shelf {
  first: Page<"a">;
  second: Page<"b", 5>;
  third: Page<"c", 7>;
  colour: Page<"d", 1>;
  none: Page<"e", 2>;
}

const pageName = "cx";

model Named {
  page: Page<pageName>;
}
