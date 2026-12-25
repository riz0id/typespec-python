import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { unionOf } from "../src/collect/type-expr.js";
import type { PyDataclass, PyLiteralValue, PyModule, PyType } from "../src/ir.js";
import { pyString } from "../src/render/decl.js";
import { renderModule } from "../src/render/module.js";

type Con = Extract<PyType, { kind: "con" }>;
const builtin = (name: string): Con => ({ kind: "con", name, args: [] });
const lib = (module: string, name: string): Con => ({ kind: "con", module, name, args: [] });

describe("renderModule", () => {
  it("prints a dataclass with a docstring, field docs and an optional field", () => {
    const vector: PyDataclass = {
      kind: "dataclass",
      name: "Vector2",
      params: [],
      doc: ["A vector."],
      exported: true,
      fields: [
        { name: "x", type: builtin("float"), optional: false, doc: ["The X"] },
        { name: "y", type: { kind: "union", items: [builtin("float"), { kind: "none" }] }, optional: true },
      ],
    };
    const mod: PyModule = { name: "geometry.vector2", decls: [vector] };
    assert.equal(
      renderModule(mod),
      `from __future__ import annotations

import dataclasses

__all__ = [
    "Vector2",
]


@dataclasses.dataclass(frozen=True, kw_only=True)
class Vector2:
    """A vector."""

    #: The X
    x: float
    y: float | None = None
`,
    );
  });

  it("imports the standard-library and project modules a declaration names", () => {
    const mod: PyModule = {
      name: "pets.dogs",
      decls: [
        {
          kind: "dataclass",
          name: "Dog",
          params: [],
          exported: true,
          fields: [
            { name: "born", type: lib("datetime", "date"), optional: false },
            { name: "owner", type: lib("pets.cats", "Cat"), optional: false },
          ],
        },
      ],
    };
    const text = renderModule(mod);
    assert.match(
      text,
      /^from __future__ import annotations\n\nimport dataclasses\nimport datetime\n\nimport pets\.cats\n/,
    );
  });

  it("prints a PEP 695 alias with its parameters", () => {
    const mod: PyModule = {
      name: "pets",
      decls: [
        {
          kind: "alias",
          name: "Maybe",
          params: [{ name: "T" }],
          exported: false,
          target: { kind: "union", items: [{ kind: "var", name: "T" }, { kind: "none" }] },
        },
      ],
    };
    assert.match(renderModule(mod), /\ntype Maybe\[T\] = T \| None\n$/);
  });

  it("prints a protocol method with a keyword-only optional parameter", () => {
    const mod: PyModule = {
      name: "pets",
      decls: [
        {
          kind: "protocol",
          name: "Fetch",
          params: [],
          bases: [],
          exported: true,
          methods: [
            {
              name: "get",
              params: [
                { name: "id", type: builtin("str"), optional: false },
                { name: "limit", type: { kind: "union", items: [builtin("int"), { kind: "none" }] }, optional: true },
                { name: "offset", type: builtin("int"), optional: false },
              ],
              returns: { kind: "none" },
            },
          ],
        },
      ],
    };
    assert.match(
      renderModule(mod),
      /def get\(self, id: str, \*, limit: int \| None = None, offset: int\) -> None: \.\.\.\n/,
    );
  });

  it("prints an enum with the base class it was given", () => {
    const mod: PyModule = {
      name: "pets",
      decls: [
        {
          kind: "enum",
          name: "Colour",
          base: "StrEnum",
          exported: true,
          members: [{ name: "red", value: "RED" }],
        },
      ],
    };
    assert.match(renderModule(mod), /\nclass Colour\(enum\.StrEnum\):\n {4}red = "RED"\n$/);
  });

  it("prints a flag member with no value as enum.auto()", () => {
    const mod: PyModule = {
      name: "pets",
      decls: [
        {
          kind: "enum",
          name: "Perm",
          base: "Flag",
          exported: false,
          members: [{ name: "read" }, { name: "write", value: 8 }],
        },
      ],
    };
    assert.match(renderModule(mod), /\nclass Perm\(enum\.Flag\):\n {4}read = enum\.auto\(\)\n {4}write = 8\n$/);
  });
});

describe("constraints and secret fields", () => {
  const none = { kind: "none" } as const;
  const nullable = (t: PyType): PyType => ({ kind: "union", items: [t, none] });
  const dataclassOf = (fields: PyDataclass["fields"]): PyModule => ({
    name: "pets",
    decls: [{ kind: "dataclass", name: "Cat", params: [], exported: true, fields }],
  });

  it("writes a secret field with repr=False, and an optional one with a None default", () => {
    const text = renderModule(
      dataclassOf([
        { name: "token", type: builtin("str"), optional: false, secret: true },
        { name: "pin", type: nullable(builtin("str")), optional: true, secret: true },
      ]),
    );
    assert.match(
      text,
      /\n {4}token: str = dataclasses\.field\(repr=False\)\n {4}pin: str \| None = dataclasses\.field\(default=None, repr=False\)\n/,
    );
  });

  it("wraps a secret field's call when the line is too long, and parenthesises the value when the call's start is too long", () => {
    const wrapped = "a".repeat(50);
    const parenthesised = "b".repeat(60);
    const text = renderModule(
      dataclassOf([
        { name: wrapped, type: builtin("str"), optional: false, secret: true },
        { name: parenthesised, type: builtin("str"), optional: false, secret: true },
      ]),
    );
    assert.ok(text.includes(`    ${wrapped}: str = dataclasses.field(\n        repr=False\n    )\n`));
    assert.ok(text.includes(`    ${parenthesised}: str = (\n        dataclasses.field(repr=False)\n    )\n`));
  });

  it("checks an exclusive bound with a comparison that includes the bound", () => {
    const text = renderModule(
      dataclassOf([
        {
          name: "x",
          type: builtin("int"),
          optional: false,
          checks: [{ subject: "value", side: "min", exclusive: true, value: "0", decimal: false }],
        },
      ]),
    );
    assert.match(
      text,
      / {4}def __post_init__\(self\) -> None:\n {8}if self\.x <= 0:\n {12}raise builtins\.ValueError\(f"x must be greater than 0, got \{self\.x!r\}"\)\n/,
    );
  });

  it("checks the length of a nullable string only when it is set, and names it as a length", () => {
    const text = renderModule(
      dataclassOf([
        {
          name: "code",
          type: nullable(builtin("str")),
          optional: false,
          checks: [{ subject: "length", side: "max", exclusive: false, value: "9", decimal: false }],
        },
      ]),
    );
    assert.match(text, /^import builtins$/m);
    assert.match(text, / {8}if self\.code is not None and builtins\.len\(self\.code\) > 9:\n/);
    assert.match(text, /f"code length must be at most 9, got \{builtins\.len\(self\.code\)\}"/);
  });

  it("writes a whole-number Decimal bound as an integer, and any other as a string", () => {
    const text = renderModule(
      dataclassOf([
        {
          name: "price",
          type: lib("decimal", "Decimal"),
          optional: false,
          checks: [
            { subject: "value", side: "min", exclusive: false, value: "-1", decimal: true },
            { subject: "value", side: "max", exclusive: true, value: "0.5", decimal: true },
          ],
        },
      ]),
    );
    assert.match(text, /if self\.price < decimal\.Decimal\(-1\):/);
    assert.match(text, /if self\.price >= decimal\.Decimal\("0\.5"\):/);
  });

  it("splits a check too long for one line before its comparison operator", () => {
    const name = "a".repeat(60);
    const text = renderModule(
      dataclassOf([
        {
          name,
          type: builtin("str"),
          optional: false,
          checks: [{ subject: "length", side: "min", exclusive: false, value: "1", decimal: false }],
        },
      ]),
    );
    assert.ok(text.includes(`        if (\n            builtins.len(self.${name})\n            < 1\n        ):\n`));
  });
});

describe("typing.Literal", () => {
  const literal = (...values: PyLiteralValue[]): PyType => ({ kind: "literal", values });
  const fieldsOf = (fields: PyDataclass["fields"]): PyModule => ({
    name: "pets",
    decls: [{ kind: "dataclass", name: "Cat", params: [], exported: true, fields }],
  });
  const colour = (module: string | undefined): Extract<PyType, { kind: "con" }> => ({
    kind: "con",
    module,
    name: "Colour",
    args: [],
  });

  it("writes string, integer, boolean and enum-member values as Python literals", () => {
    const text = renderModule(
      fieldsOf([
        { name: "kind", type: literal({ kind: "str", value: "cat" }), optional: false },
        { name: "legs", type: literal({ kind: "int", text: "-1" }, { kind: "int", text: "4" }), optional: false },
        { name: "ok", type: literal({ kind: "bool", value: true }, { kind: "bool", value: false }), optional: false },
        { name: "colour", type: literal({ kind: "member", enum: colour("pets"), name: "red" }), optional: false },
        {
          name: "shade",
          type: literal({ kind: "member", enum: colour("pets.colours"), name: "red" }),
          optional: false,
        },
      ]),
    );
    assert.ok(
      text.includes(
        [
          '    kind: typing.Literal["cat"]',
          "    legs: typing.Literal[-1, 4]",
          "    ok: typing.Literal[True, False]",
          "    colour: typing.Literal[Colour.red]",
          "    shade: typing.Literal[pets.colours.Colour.red]",
          "",
        ].join("\n"),
      ),
    );
    assert.match(text, /import dataclasses\nimport typing\n\nimport pets\.colours\n/);
  });

  it("imports typing for a literal nested in another type, and not otherwise", () => {
    const nested = renderModule(
      fieldsOf([{ name: "tags", type: { kind: "list", elem: literal({ kind: "str", value: "x" }) }, optional: false }]),
    );
    assert.match(nested, /^from __future__ import annotations\n\nimport dataclasses\nimport typing\n/);
    assert.match(nested, /\n {4}tags: list\[typing\.Literal\["x"\]\]\n/);
    assert.doesNotMatch(renderModule(fieldsOf([{ name: "n", type: builtin("int"), optional: false }])), /typing/);
  });

  it("prints an alias of literal values as one Literal", () => {
    const mod: PyModule = {
      name: "pets",
      decls: [
        {
          kind: "alias",
          name: "Mode",
          params: [],
          exported: false,
          target: literal({ kind: "str", value: "fast" }, { kind: "str", value: "slow" }),
        },
      ],
    };
    const text = renderModule(mod);
    assert.match(text, /^from __future__ import annotations\n\nimport typing\n/);
    assert.match(text, /\ntype Mode = typing\.Literal\["fast", "slow"\]\n$/);
  });

  it("merges the literal items of a union into one Literal, where the first one is", () => {
    const merged = unionOf([
      literal({ kind: "str", value: "a" }),
      builtin("int"),
      literal({ kind: "str", value: "b" }, { kind: "str", value: "a" }),
    ]);
    assert.deepEqual(merged, {
      kind: "union",
      items: [literal({ kind: "str", value: "a" }, { kind: "str", value: "b" }), builtin("int")],
    });
  });
});

describe("default values", () => {
  const str = builtin("str");
  const catOf = (fields: PyDataclass["fields"]): PyModule => ({
    name: "pets",
    decls: [{ kind: "dataclass", name: "Cat", params: [], exported: true, fields }],
  });

  it("writes a list, dict and object default as a default_factory, and an empty list as list", () => {
    const text = renderModule(
      catOf([
        {
          name: "tags",
          type: { kind: "list", elem: str },
          optional: false,
          default: { kind: "list", items: [{ kind: "str", value: "a" }] },
        },
        { name: "none", type: { kind: "list", elem: str }, optional: false, default: { kind: "list", items: [] } },
        {
          name: "labels",
          type: { kind: "dict", key: str, value: str },
          optional: false,
          default: { kind: "dict", entries: [{ key: "top", value: { kind: "str", value: "x" } }] },
        },
        {
          name: "size",
          type: builtin("Size"),
          optional: false,
          default: {
            kind: "object",
            type: builtin("Size"),
            args: [{ name: "width", value: { kind: "number", text: "1" } }],
          },
        },
      ]),
    );
    assert.ok(text.includes('    tags: list[str] = dataclasses.field(default_factory=lambda: ["a"])\n'));
    assert.ok(text.includes("    none: list[str] = dataclasses.field(default_factory=list)\n"));
    assert.ok(text.includes('    labels: dict[str, str] = dataclasses.field(default_factory=lambda: {"top": "x"})\n'));
    assert.ok(text.includes("    size: Size = dataclasses.field(default_factory=lambda: Size(width=1))\n"));
  });

  it("writes an empty dict as dict, and a secret field's factory with repr=False", () => {
    const text = renderModule(
      catOf([
        {
          name: "counts",
          type: { kind: "dict", key: str, value: builtin("int") },
          optional: false,
          default: { kind: "dict", entries: [] },
        },
        {
          name: "token",
          type: { kind: "list", elem: str },
          optional: false,
          secret: true,
          default: { kind: "list", items: [{ kind: "str", value: "t" }] },
        },
      ]),
    );
    assert.ok(text.includes("    counts: dict[str, int] = dataclasses.field(default_factory=dict)\n"));
    assert.ok(text.includes('    token: list[str] = dataclasses.field(default_factory=lambda: ["t"], repr=False)\n'));
  });

  it("imports decimal for a decimal inside a collection, and the module of a class an object calls", () => {
    const sizes = lib("pets.sizes", "Size");
    const text = renderModule({
      name: "pets.cats",
      decls: [
        {
          kind: "dataclass",
          name: "Cat",
          params: [],
          exported: true,
          fields: [
            {
              name: "prices",
              type: { kind: "list", elem: lib("decimal", "Decimal") },
              optional: false,
              default: { kind: "list", items: [{ kind: "decimal", text: "1.5" }] },
            },
            {
              name: "size",
              type: sizes,
              optional: false,
              default: { kind: "object", type: sizes, args: [{ name: "width", value: { kind: "number", text: "1" } }] },
            },
          ],
        },
      ],
    });
    assert.ok(text.includes("import decimal\n"));
    assert.ok(text.includes("import pets.sizes\n"));
    assert.ok(
      text.includes(
        '    prices: list[decimal.Decimal] = dataclasses.field(\n        default_factory=lambda: [decimal.Decimal("1.5")]\n    )\n',
      ),
    );
    assert.ok(
      text.includes(
        "    size: pets.sizes.Size = dataclasses.field(\n        default_factory=lambda: pets.sizes.Size(width=1)\n    )\n",
      ),
    );
  });

  it("wraps a nested factory one item per line, each with a trailing comma", () => {
    const long = "a".repeat(40);
    const other = "b".repeat(40);
    const text = renderModule(
      catOf([
        {
          name: "rows",
          type: { kind: "list", elem: { kind: "list", elem: str } },
          optional: false,
          default: {
            kind: "list",
            items: [
              {
                kind: "list",
                items: [
                  { kind: "str", value: long },
                  { kind: "str", value: other },
                ],
              },
            ],
          },
        },
      ]),
    );
    const block = [
      "    rows: list[list[str]] = dataclasses.field(",
      "        default_factory=lambda: [",
      "            [",
      `                "${long}",`,
      `                "${other}",`,
      "            ],",
      "        ],",
      "    )",
    ].join("\n");
    assert.ok(text.includes(block));
  });
});

describe("tuples, type parameters and new types", () => {
  const str = builtin("str");
  const int = builtin("int");
  const catOf = (fields: PyDataclass["fields"]): PyModule => ({
    name: "pets",
    decls: [{ kind: "dataclass", name: "Cat", params: [], exported: true, fields }],
  });

  it("writes a tuple type, the empty tuple, and inline tuple defaults", () => {
    const text = renderModule(
      catOf([
        { name: "pair", type: { kind: "tuple", items: [int, str] }, optional: false },
        { name: "none", type: { kind: "tuple", items: [] }, optional: false, default: { kind: "tuple", items: [] } },
        {
          name: "one",
          type: { kind: "tuple", items: [str] },
          optional: false,
          default: { kind: "tuple", items: [{ kind: "str", value: "a" }] },
        },
        {
          name: "two",
          type: { kind: "tuple", items: [int, lib("decimal", "Decimal")] },
          optional: false,
          default: {
            kind: "tuple",
            items: [
              { kind: "number", text: "1" },
              { kind: "decimal", text: "2.5" },
            ],
          },
        },
      ]),
    );
    assert.ok(text.includes("    pair: tuple[int, str]\n"));
    assert.ok(text.includes("    none: tuple[()] = ()\n"));
    assert.ok(text.includes('    one: tuple[str] = ("a",)\n'));
    assert.ok(text.includes('    two: tuple[int, decimal.Decimal] = (1, decimal.Decimal("2.5"))\n'));
    assert.ok(text.includes("import decimal\n"));
  });

  it("writes a tuple with a list in it through a factory", () => {
    const text = renderModule(
      catOf([
        {
          name: "mixed",
          type: { kind: "tuple", items: [str, { kind: "list", elem: str }] },
          optional: false,
          default: {
            kind: "tuple",
            items: [
              { kind: "str", value: "a" },
              { kind: "list", items: [] },
            ],
          },
        },
      ]),
    );
    assert.ok(
      text.includes('    mixed: tuple[str, list[str]] = dataclasses.field(default_factory=lambda: ("a", []))\n'),
    );
  });

  it("wraps a tuple of one item with its comma on the item's line", () => {
    const text = renderModule(
      catOf([
        {
          name: "only",
          type: { kind: "tuple", items: [{ kind: "list", elem: str }] },
          optional: false,
          default: { kind: "tuple", items: [{ kind: "list", items: [{ kind: "str", value: "a".repeat(70) }] }] },
        },
      ]),
    );
    assert.ok(
      text.includes(`        default_factory=lambda: (\n            ["${"a".repeat(70)}"],\n        ),\n    )\n`),
    );
  });

  it("writes the bound and the default of a type parameter, and imports their modules", () => {
    const pet = lib("animals", "Pet");
    const mod: PyModule = {
      name: "pets",
      decls: [
        {
          kind: "dataclass",
          name: "Page",
          params: [
            { name: "T", bound: pet, default: lib("animals", "Dog") },
            { name: "U", default: { kind: "var", name: "T" } },
          ],
          exported: true,
          fields: [],
        },
        {
          kind: "protocol",
          name: "Store",
          bases: [],
          params: [{ name: "K", bound: { kind: "union", items: [str, int] } }],
          exported: true,
          methods: [],
        },
        {
          kind: "alias",
          name: "Maybe",
          params: [{ name: "T", default: lib("datetime", "date") }],
          exported: true,
          target: { kind: "union", items: [{ kind: "var", name: "T" }, { kind: "none" }] },
        },
      ],
    };
    const text = renderModule(mod);
    assert.ok(text.includes("class Page[T: animals.Pet = animals.Dog, U = T]:\n"));
    assert.ok(text.includes("class Store[K: str | int](typing.Protocol):\n"));
    assert.ok(text.includes("type Maybe[T = datetime.date] = T | None\n"));
    assert.ok(text.includes("import datetime\n"));
    assert.ok(text.includes("import animals\n"));
  });

  it("writes a new type with its doc, and a value of it through a factory", () => {
    const id = builtin("Id");
    const mod: PyModule = {
      name: "pets",
      decls: [
        { kind: "newtype", name: "Id", base: str, doc: ["An id."], exported: true },
        { kind: "newtype", name: "Day", base: lib("datetime", "date"), exported: false },
        {
          kind: "dataclass",
          name: "Cat",
          params: [],
          exported: true,
          fields: [
            {
              name: "id",
              type: id,
              optional: false,
              default: { kind: "call", type: id, value: { kind: "str", value: "a" } },
            },
            {
              name: "tag",
              type: lib("ids", "Tag"),
              optional: false,
              default: { kind: "call", type: lib("ids", "Tag"), value: { kind: "str", value: "t" } },
            },
          ],
        },
      ],
    };
    const text = renderModule(mod);
    assert.ok(text.includes('#: An id.\nId = typing.NewType("Id", str)\n'));
    assert.ok(text.includes('Day = typing.NewType("Day", datetime.date)\n'));
    assert.ok(text.includes('__all__ = [\n    "Cat",\n    "Id",\n]\n'));
    assert.ok(text.includes("import datetime\nimport typing\n\nimport ids\n"));
    assert.ok(text.includes('    id: Id = dataclasses.field(default_factory=lambda: Id("a"))\n'));
    assert.ok(text.includes('    tag: ids.Tag = dataclasses.field(default_factory=lambda: ids.Tag("t"))\n'));
  });
});

describe("pyString", () => {
  it("escapes quotes, backslashes and newlines", () => {
    assert.equal(pyString('a "b" \\ c\n'), '"a \\"b\\" \\\\ c\\n"');
  });
});
