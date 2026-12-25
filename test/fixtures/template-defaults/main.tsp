namespace Pets;

model Pet {
  name: string;
}

model Dog extends Pet {
  breed: string;
}

/** A page of items, of strings unless said otherwise. */
model Page<T = string> {
  items: T[];
}

model Litter<T extends Pet = Dog> {
  pets: T[];
}

model Pair<A, B = A, C = A | B | null> {
  first: A;
  second: B;
  third: C;
}

union Result<T, E = string> {
  ok: T,
  err: E,
}

interface Reader<T extends Pet = Pet, K = "id" | "name"> {
  read(key: K): T;
}

model Shelter {
  names: Page;
  counts: Page<int32>;
  litter: Litter;
  pair: Pair<string>;
  result: Result<Dog>;
}
