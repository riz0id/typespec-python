namespace Ids {
  /** The id of a pet. */
  scalar PetId extends string;

  scalar TagId extends PetId;
}

namespace Pets {
  scalar Age extends int32;

  /** An amount of money. */
  scalar Money extends decimal;

  #deprecated "Use Money."
  scalar Pence extends int64;

  @python_name("Moment")
  scalar when extends utcDateTime;

  internal scalar Secret extends bytes;

  scalar Weight extends float64;

  /** Anything. */
  scalar Raw;

  /** A switch. */
  scalar Flag extends boolean;
  scalar On extends Flag;

  model Named<T extends string> {
    name: T;
  }

  model Cat {
    id: Ids.PetId;
    tag: Ids.TagId = "t1";
    other?: Ids.PetId = "none";

    @minValue(0)
    @maxValue(40)
    age: Age = 1;

    price: Money = 9.5;
    born: when;
    secret?: Secret | null;

    @minLength(1)
    nick: Ids.PetId | null = "kit";

    weights: Weight[] = #[1.5, 2];
    owner: Named<Ids.PetId>;
    ages: Record<Age>;
    blob: Raw;
    on: On = true;
    flags: Flag[] = #[true];
  }

  interface Vet {
    weigh(id: Ids.PetId): Weight;
  }
}
