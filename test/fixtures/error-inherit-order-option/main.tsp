namespace Pets;

@python_dataclass(Python.Mutability.Mutable)
model Plain {
  name: string;
}

/** No decorator: the option decides, so the exception comes after the model. */
@error
model OptionOrder extends Plain {
  code: string;
}

/** Its own decorator overrides the option. */
@python_error(Python.InheritOrder.Before)
@error
model DecoratorOrder extends Plain {
  code: string;
}
