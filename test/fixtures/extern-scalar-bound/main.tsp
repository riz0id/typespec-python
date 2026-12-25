namespace Pets;

@extern_python("acme_models.money.Cents")
scalar Cents extends int64;

model Order {
  @minValue(0)
  total: Cents;
}
