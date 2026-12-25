namespace Records;

@python_str("{key}: {value}")
model Entry {
  key: string;
  value: int32;
}

/** Literal braces are doubled, and conversions and format specs are passed through. */
@python_str("{{{name}}} {count:>4} {ratio:.2f} {label!r}")
model Formatted {
  name: string;
  count: int32;
  ratio: float64;
  label: string;
}

/** A renamed property is named by its TypeSpec name, and written as its Python name. */
@python_str("{class} ({note})")
model Tagged {
  @python_name("klass")
  class: string;

  note?: string;
}

/** An inherited property is a field of the base class, and the subclass names it. */
model Animal {
  name: string;
}

@python_str("{name} the {kind}")
model Dog extends Animal {
  kind: string;
}

/** A subclass may carry its own format, which replaces the base's `__str__`. */
@python_str("puppy {name}")
model Puppy extends Dog {}

/** A copy made with `is` takes no format: its class is its own, with its own `__str__`. */
model Copied is Entry;

/** The quote and the backslash are escaped in the generated f-string. */
@python_str("\"{word}\" \\")
model Quoted {
  word: string;
}

/** An `@error` root's format replaces the repr that `__str__` returns by default. */
@error
@python_str("{code}: {message}")
model Failure {
  code: int32;
  message: string;
}

@error
@python_str("not found: {id}")
model NotFound extends Failure {
  id: string;
}

/** A template declaration's format is read from its syntax, since its decorators never run. */
@python_str("{count} items")
model Page<T> {
  items: T[];
  count: int32;
}

/** A format too long for one line is wrapped as implicit concatenation, since ruff will not split a string. */
@python_str("Account {owner} was opened on {opened} with a balance of {balance:>12} and a long trailing description of the account state")
model Account {
  owner: string;
  opened: string;
  balance: decimal;
}
