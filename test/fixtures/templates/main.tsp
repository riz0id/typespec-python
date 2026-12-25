namespace Pets;

model Page<T> {
  items: T[];
  next?: string;
}

model Dogs {
  page: Page<string>;
}
