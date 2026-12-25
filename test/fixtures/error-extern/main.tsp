namespace Pets;

/** Already defined in Python, so its base is whatever that class names. */
@error
@extern_python("elsewhere.Gone")
model Gone {}

model Pet {
  id: string;
}
