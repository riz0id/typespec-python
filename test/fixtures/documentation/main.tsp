namespace Pets;

/**
 * A dog, from a doc comment.
 */
model Dog {
  @doc("The dog's name.\nIt has two lines.")
  name: string;

  #deprecated "Use Animal instead."
  breed: string;
}

@doc("Quotes \"\"\" and backslash \\ survive.")
model Cat {
  name: string;
}
