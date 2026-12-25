namespace Pets;

enum Colour {
  red,
  blue,
}

model Dog {
  name: string;
}

model Cat {
  name: string;
}

model Page<T> {
  items: T[];
}

@error
model Problem<T> {
  detail: T;
}

@error
model Missing extends Problem<Dog | Cat> {
  code: string;
}

model Owner {
  pet: Dog | Cat;
  id?: string | int32;
  mood: "happy" | "sad" | int32;
  colour: Colour.red | "none";
  count: int32 | int64;
  when: duration | string;
  pets: (Dog | Cat)[];
  page: Page<Dog | Cat>;
}

union Shape {
  Pet: Dog | Cat,
  Name: string | int32,
}

alias Pet = Dog | Cat;

interface Clinic {
  admit(pet: Dog | Cat, note?: string | null): Dog | Cat;
}
