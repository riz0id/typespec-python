namespace Pets;

model Owner {
  name: string;
}

model Cat {
  nick?: string;
  owner: Owner | null;
}
