namespace Pets;

model Pet {
  id: string;
}

/** Copies the properties of Pet, and adds one. */
model Dog is Pet {
  breed: string;
}

model Cat {
  /** The lives left. */
  lives: int32;

  ...Pet;
  name: string;
}

model Pair<T> {
  first: T;
}

model Label is Pair<string> {
  caption?: string;
}

model Address<TState> {
  state: TState;
  city: string;
}

/** The state is removed, since it is never. */
model UKAddress is Address<never>;

model Gone {
  gone: never;
  name: string;
}

enum Colour {
  red,
  blue,
}

model Ball {
  radius: float64 = 1.5;
  name?: string = "ball";
  colour: Colour = Colour.red;
  bouncy: boolean = true;
  owner: string | null = null;
}
