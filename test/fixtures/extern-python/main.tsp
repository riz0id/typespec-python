namespace Pets;

@extern_python("acme_models.users.User")
model User {
  name: string;
}

@extern_python("acme_models.users.Role")
enum Role {
  admin,
  guest,
}

@extern_python("acme_models.users.Shape")
union Shape {
  circle: float64,
  square: float64,
}

@extern_python("acme_models.common.Email")
scalar Email;

@extern_python("acme_models.common.Page")
model Page<T> {
  items: T[];
}

@extern_python("acme_models.users.UserStore")
interface UserStore {
  find(id: string): User;
}

alias Member = User;

model Account {
  user: User;
  role: Role;
  shape: Shape;
  email: Email;
  page: Page<User>;
  member: Member;
  contacts?: Page<Email>;
}

/** Extends an extern model, so its class is a subclass of the hand-written one. */
model Admin extends User {
  level: int32;
}
