namespace Pets {
  /** The pet was not found. */
  @error
  model NotFound {
    /** The ID that was looked up. */
    id: string;

    @secret
    token?: string;
  }

  /** The request was refused. */
  @error
  model Refused extends NotFound {
    reason: string;
  }

  @error
  model Unavailable {
    /** Seconds to wait. */
    @minValue(0)
    retryAfter: int32;
  }

  /** Inherits the check on `retryAfter`, and adds a field. */
  @error
  model Late extends Unavailable {
    reason: string;
  }

  /** Replaces the check on `retryAfter` with its own. */
  @error
  model Expired extends Unavailable {
    @minValue(10)
    retryAfter: int32;
  }

  @error
  model Problem<T> {
    detail: T;
  }

  /** The base is a template instance. */
  @error
  model Ticket extends Problem<string> {
    code: string;
  }

  @error
  model Exception {
    message: string;
  }

  @python_dataclass(Python.Mutability.Mutable)
  model Pet {
    id: string;
  }

  /** The base is not an error, so the class is an exception and a subclass of the base. */
  @error
  model Missing extends Pet {
    reason: string;
  }

  /** A spread copies the properties, and the class has no base but the exception. */
  @error
  model Lost {
    ...Pet;
    where: string;
  }

  /** The base refers back to this model, so the two share a dependency level. */
  @error
  model Timeout {
    retry?: Abort;
  }

  @error
  model Abort extends Timeout {}
}

namespace Shelter {
  /** The base is an error in another module. */
  @error
  model Full extends Pets.NotFound {
    capacity: int32;
  }
}
