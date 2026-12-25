namespace Pets;

@python_dataclass(Python.Mutability.Mutable)
model Plain {
  name: string;
}

/** No order given: the exception comes before the model. */
@error
model DefaultOrder extends Plain {
  code: string;
}

/** The exception comes before the model, as given. */
@python_error(Python.InheritOrder.Before)
@error
model BeforeOrder extends Plain {
  code: string;
}

/** The exception comes after the model. */
@python_error(Python.InheritOrder.After)
@error
model AfterOrder extends Plain {
  code: string;
}
