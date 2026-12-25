namespace Pets;

model Animal {
  @minValue(0)
  age: int32;

  name: string;
}

/** Inherits name, and checks an age of its own. */
model Dog extends Animal {
  @minValue(1)
  age: int32;

  breed: string;
}

model Pair<T> {
  first: T;
}

model Label extends Pair<string> {
  caption?: string;
}

@error
model Problem {
  reason: string;
}

/** Extends an error, so it is an error too. */
model Late extends Problem {
  when: string;
}
