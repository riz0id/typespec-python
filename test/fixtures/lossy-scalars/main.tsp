namespace Pets;

model Measures {
  count: integer;
  small: int8;
  ratio: float32;
  amount: numeric;
  when: offsetDateTime;
  wait: duration;
  day: plainDate;
  at: utcDateTime;
  raw: bytes;
  flag: boolean;
  anything: unknown;
}
