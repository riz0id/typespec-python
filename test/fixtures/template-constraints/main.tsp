namespace Animals {
  model Pet {
    name: string;
  }

  model Dog extends Pet {
    breed: string;
  }

  enum Size {
    small,
    large,
  }
}

namespace Shelter {
  /** A page of pets. */
  model Page<T extends Animals.Pet> {
    items: T[];
  }

  model Tagged<K extends string | int32, V extends unknown> {
    key: K;
    value: V;
  }

  model Sized<S extends Animals.Size, L extends string[]> {
    size: S;
    labels: L;
  }

  union Found<T extends Animals.Pet> {
    one: T,
    many: T[],
  }

  interface Store<T extends Animals.Pet, K extends string> {
    get(key: K): T;
    put(key: K, pet: T): void;
  }

  model Kennel {
    dogs: Page<Animals.Dog>;
    tagged: Tagged<"id", Animals.Dog>;
    sized: Sized<Animals.Size.small, string[]>;
    found: Found<Animals.Dog>;
  }
}
