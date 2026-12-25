/**
 * A Python string literal for any text. JSON string escapes are valid Python escapes, so JSON
 * encoding gives a correct literal.
 */
export function pyString(text: string): string {
  return JSON.stringify(text);
}
