namespace Pets;

model Cat {
  /** Lives left, from 1 to 9. */
  @minValue(1)
  @maxValue(9)
  lives: uint8;

  /** Age in years, when it is known. */
  @minValue(0)
  age?: int32;

  @maxValue(100)
  weight: float64 | null;

  @minValue(0.5)
  height: float32;

  @minValue(0.1)
  @maxValue(9.9)
  price: decimal;

  @minValue(-1)
  offset: integer;

  name: string;
}

model Kitten extends Cat {
  @maxValue(3)
  lives: uint8;
}

model Tabby {
  ...Cat;
}

model Page<T> {
  @minValue(1)
  count: int32;

  items: T[];
}

model Counter {
  @minValue(1)
  number_of_lives_remaining_after_the_last_check: int32;

  @minValue(1)
  @maxValue(100)
  number_of_lives_remaining_after_the_last_check_in_days?: int32;
}

union Shape {
  circle: {
    @minValue(0)
    radius: float64,
  },
  square: {
    side: float64,
  },
}

model Gauge {
  /** The reading, strictly above zero. */
  @minValueExclusive(0)
  reading: float64;

  @maxValueExclusive(10)
  level?: decimal;

  @minValueExclusive(0.5)
  @maxValueExclusive(2.5)
  ratio: decimal;
}
