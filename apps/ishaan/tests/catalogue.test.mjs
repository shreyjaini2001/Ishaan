import test from "node:test";
import assert from "node:assert/strict";
import { INITIAL_PARIVAARS, normalizeCatalogueName, suggestParivaars, catalogueLabel } from "../src/catalogue.mjs";

const examples = [
  { id: "example_orchard", name: "Orchard Parivaar", nameHi: "उपवन परिवार", context: "Example North", aliases: ["Orchard Family", "उपवन खानदान"] },
  { id: "example_riverside", name: "Riverside Parivaar", nameHi: "नदी परिवार", context: "Example South", aliases: ["Riverbank Family"] },
  { id: "example_orchid", name: "Orchid Parivaar", nameHi: "पुष्प परिवार", context: "Example East", aliases: [] },
];
const ids = entries => entries.map(entry => entry.id);

test("reviewed bilingual names share stable IDs, while unreviewed script variants are not invented", () => {
  assert.equal(new Set(INITIAL_PARIVAARS.map(entry => entry.id)).size, INITIAL_PARIVAARS.length);
  for (const entry of INITIAL_PARIVAARS) {
    assert.equal(typeof entry.id, "string");
    assert.ok(entry.id.length > 0);
    assert.equal(catalogueLabel(entry, "en"), entry.name);
    assert.equal(catalogueLabel(entry, "hi"), entry.nameHi || entry.name);
  }
  assert.equal(catalogueLabel({ id: "unreviewed", name: "Unreviewed Family", nameHi: "" }, "hi"), "Unreviewed Family");
  assert.equal(catalogueLabel(examples[0], "hi"), "उपवन परिवार");
});

test("name normalization folds case and spacing and NFC only without erasing identity-bearing script", () => {
  assert.equal(normalizeCatalogueName("  Orchard   FAMILY \t"), normalizeCatalogueName("orchard family"));
  assert.equal(normalizeCatalogueName("Cafe\u0301"), normalizeCatalogueName("Café"));
  assert.equal(normalizeCatalogueName("  उपवन   परिवार "), normalizeCatalogueName("उपवन परिवार"));
  assert.notEqual(normalizeCatalogueName("Orchard"), normalizeCatalogueName("उपवन"));
  assert.notEqual(normalizeCatalogueName("कला"), normalizeCatalogueName("काला"));
});

test("exact reviewed labels and aliases rank first, including Hindi, without duplicate entries", () => {
  for (const query of ["orchard parivaar", "  ORCHARD   FAMILY ", "उपवन परिवार", "उपवन खानदान"]) {
    const suggested = suggestParivaars(examples, query);
    assert.equal(suggested[0]?.id, "example_orchard", query);
    assert.equal(new Set(ids(suggested)).size, suggested.length);
  }
  assert.equal(suggestParivaars(examples, "Riverbank Family")[0]?.id, "example_riverside");
});

test("bounded spelling suggestions preserve catalogue records and do not imply identity selection", () => {
  const before = structuredClone(examples);
  assert.equal(suggestParivaars(examples, "Orchrd Parivaar")[0]?.id, "example_orchard");
  const prefix = suggestParivaars(examples, "Orch", 1);
  assert.equal(prefix.length, 1);
  assert.ok(["example_orchard", "example_orchid"].includes(prefix[0].id));
  assert.deepEqual(suggestParivaars(examples, "Completely Unrelated Mountain Collective"), []);
  assert.deepEqual(examples, before);
  assert.deepEqual(Object.keys(prefix[0]).sort(), Object.keys(examples.find(entry => entry.id === prefix[0].id)).sort());
});

test("similar spelling and a shared generic family label do not combine distinct canonical records", () => {
  const separate = [
    { id: "example_north", name: "Example Nanaji North", nameHi: "उदाहरण नानाजी उत्तर", aliases: [], context: "North village" },
    { id: "example_south", name: "Example Nanaji South", nameHi: "उदाहरण नानाजी दक्षिण", aliases: [], context: "South village" },
  ];
  const result = suggestParivaars(separate, "Example Nanaji", 5);
  assert.deepEqual(ids(result).sort(), ["example_north", "example_south"]);
  assert.equal(separate.length, 2);
  assert.equal(suggestParivaars(separate, "Example Nanaji North")[0]?.id, "example_north");
});
