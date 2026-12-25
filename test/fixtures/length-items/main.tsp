namespace Labels;

model Tag {
  /** The text, from 1 to 9 characters. */
  @minLength(1)
  @maxLength(9)
  label: string;

  @minLength(2)
  code?: string;

  @maxLength(40)
  homepage: url;

  @minItems(1)
  @maxItems(3)
  colours: string[];

  @minItems(0)
  notes?: string[];

  @maxItems(2)
  extra: int32[] | null;

  @minLength(1)
  @maxLength(12)
  a_name_that_is_long_enough_to_wrap_the_length_check_line: string;
}

model Page<T> {
  @minItems(1)
  @maxItems(50)
  items: T[];

  @minLength(3)
  cursor: string;
}

union Shape {
  polygon: {
    @minItems(3)
    points: int32[],
  },
  point: {
    x: int32,
  },
}
