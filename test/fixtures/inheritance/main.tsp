namespace Pets;

model Animal {
  name: string;
}

model Dog extends Animal {
  breed: string;
}

model Cat {
  ...Animal;
  lives: int8;
}
