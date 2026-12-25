import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emitPython } from "./tester.js";

/** The text of `pets.py` for declarations written in namespace `Pets`. */
async function petsPy(declarations: string): Promise<string> {
  const [result] = await emitPython().compileAndDiagnose({ "main.tsp": `namespace Pets; ${declarations}` });
  return result.outputs["pets.py"];
}

/** The block of the module text that declares `name`. Blocks are separated by two blank lines. */
function blockOf(text: string, name: string): string {
  const block = text.split("\n\n\n").find((b) => b.includes(`class ${name}`) || b.includes(`type ${name}`));
  assert.ok(block !== undefined, `no declaration named ${name}`);
  return block;
}

describe("range notes on members that are not model fields", () => {
  it("a union variant's class carries the note of its value", async () => {
    const text = await petsPy("union Shape { small: int8, big: string }");
    assert.ok(blockOf(text, "ShapeSmall").includes('"""TypeSpec int8: the range is not enforced."""'));
    assert.ok(!blockOf(text, "ShapeBig").includes("not enforced"));
  });

  it("a variant's note does not leak into the next variant", async () => {
    const text = await petsPy("union Sized { a: int8, b: uint8, c: string }");
    const b = blockOf(text, "SizedB");
    assert.ok(b.includes("TypeSpec uint8"));
    assert.ok(!b.includes("TypeSpec int8"));
  });

  it("an operation's parameter note is named after the parameter", async () => {
    const text = await petsPy("interface A { op f(limit: int8, id: string): string; }");
    assert.ok(blockOf(text, "A").includes('"""limit: TypeSpec int8: the range is not enforced."""'));
  });

  it("an operation's return note is named returns", async () => {
    const text = await petsPy("interface B { op g(): int8; }");
    assert.ok(blockOf(text, "B").includes('"""returns: TypeSpec int8: the range is not enforced."""'));
  });

  it("a parameter note does not leak into the next operation", async () => {
    const text = await petsPy("interface C { op f(a: int8): string; op g(b: string): string; }");
    const c = blockOf(text, "C");
    assert.ok(!c.slice(c.indexOf("def g")).includes("not enforced"));
  });

  it("an alias carries the note of its target", async () => {
    const text = await petsPy("alias Small = int8;");
    assert.match(text, /\n#: TypeSpec int8: the range is not enforced\.\ntype Small = int\n/);
  });
});
