namespace Pets;

model Page<K extends valueof string> {
  kind: string = K;
}

model Use {
  a: Page<"a">;
}
