namespace Pets;

@python_name("Person")
model User {
  name: string;
}

/** Copies User, under its own name. */
model Admin is User {
  role: string;
}

@extern_python("acme.Remote")
model Remote {
  id: string;
}

model Operator is Remote {
  shift: string;
}
