namespace Pets;

@python_dataclass(Python.Mutability.Mutable)
model Draft {
  title: string;
}

/** Takes the mutable setting of its base. */
model Post extends Draft {
  body: string;
}

@python_dataclass(Python.Mutability.Frozen)
model Published {
  title: string;
}
