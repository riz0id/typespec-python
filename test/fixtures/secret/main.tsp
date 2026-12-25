namespace Accounts;

model Account {
  name: string;

  /** The password. It is left out of the repr. */
  @secret
  password: string;

  @secret
  pin?: string;

  @secret
  recovery_code_that_is_long_enough_to_wrap_the_field_line_when_formatted: string;

  @secret
  backup_recovery_codes_issued_to_this_account_holder_optional?: string;
}

model Session<T> {
  @secret
  token: T;

  user: string;
}
