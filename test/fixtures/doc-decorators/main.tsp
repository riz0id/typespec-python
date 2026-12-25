namespace Docs;

/** A pet, documented by its doc comment. */
@summary("A pet, for the store.")
@example(#{ name: "Fluffy", lives: 9 })
@example(#{ name: "Rex", lives: 1 }, #{ title: "Dog", description: "A dog example." })
model Pet {
  @summary("The name.")
  @doc("The name of the pet.\nIt is shown to customers.")
  name: string;

  @example(9)
  lives: uint8;
}

@summary("A colour.")
@example(Colour.red, #{ title: "Red" })
enum Colour {
  @summary("Red.")
  red: "RED",

  blue,
}

@summary("A shape.")
union Shape {
  circle: {
    radius: float64,
  },
  square: float64,
}

interface Store {
  @summary("Gets a pet by id.")
  @returnsDoc("The pet with the id.\nIt has a name.")
  @errorsDoc("Not found, or the id is malformed.")
  get(id: string): Pet;

  @returnsDoc("Nothing.")
  remove(id: string): void;
}
