namespace Pets;

model Price {
  amount: numeric;
  @minValue(0) discount: numeric = 0;
  tax: numeric = 1.5;
  fee: decimal = 2.5;
}
