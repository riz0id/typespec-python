namespace Pets;

model Pet {
  name: string;
}

/** Reads things. */
interface Read<T> {
  /** Get one by name. */
  get(name: string): T;
}

interface Write {
  put(pet: Pet): void;
}

/** Both, and a list. */
interface Store extends Read<Pet>, Write {
  all(): Pet[];
}

interface Archive<T> extends Read<T> {
  purge(): void;
}

interface Vault extends Archive<Pet> {
  @doc("Redeclared.")
  get(name: string): Pet;
}
