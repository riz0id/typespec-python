namespace Pets;

/** Members are plain `Enum` members, the default base. */
enum Plain {
  red,
  blue: "BLUE",
}

/** Members equal their string values. */
@python_enum(Python.EnumBase.StrEnum)
enum Colour {
  @doc("The red one.")
  red: "RED",

  blue,
}

/** Members with no value are `enum.auto()`, counting from 1. */
@python_enum(Python.EnumBase.IntEnum)
enum Level {
  low: 1,
  high: 2,
  middle,
}

enum Bit {
  read: 1,
  write: 2,
}

/** Members with no value are `enum.auto()`, the next power of two. */
@python_enum(Python.EnumBase.Flag)
enum Right {
  view,
  edit,
  admin: 8,
}

/** Spreads the bits and adds a composite member. */
@python_enum(Python.EnumBase.Flag)
enum Access {
  ...Bit,
  all: 3,
}

@python_enum(Python.EnumBase.IntFlag)
enum Mode {
  ...Bit,
  execute: 4,
}
