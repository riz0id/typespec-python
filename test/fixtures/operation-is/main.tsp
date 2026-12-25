namespace Pets;

model Pet {
  name: string;
}

/** Reads one. */
op Read<T>(id: string): T;

interface Other {
  /** Remove one. */
  remove(id: string): void;
}

interface Shelf {
  read is Read<Pet>;
  /** Own doc. */
  find is Read<Pet>;
  remove is Other.remove;
}

interface Generic<T> {
  fetch is Read<T>;
}
