namespace My.Classes;

interface Nullary {
  nullary(): string;
}

@doc("The 'Semigroup' interface.")
interface Semigroup<A> {
  @doc("The join operation on A.")
  join(x: A, y: A): A;
}

interface ReadWrite<T> {
  read(id: string, limit?: int32): T;
  write(value: T): void;
}
