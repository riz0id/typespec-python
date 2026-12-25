namespace Pets;

/** Takes the project default, which is mutable here. */
model Plain {
  name: string;
}

/** Its own setting decides it, whatever the default. */
@python_dataclass(Python.Mutability.Frozen)
model Locked {
  id: string;
}

/** Takes the frozen setting of its base. */
model LockedChild extends Locked {
  extra: string;
}

/** Takes the mutable setting of its base, which takes the default. */
model Child extends Plain {
  age: int32;
}

/** An error is never frozen, so it may extend a mutable base. */
@error
model Failure extends Plain {
  code: string;
}

/** A generic model takes the default too. */
model Page<T> {
  item: T;
}

model Shelf {
  page: Page<string>;
}
