import test from "node:test";
import assert from "node:assert/strict";
import { cmToFeetInches, feetInchesToCm, normalizeAdditionalProfileFields, optionalCount, validateAdditionalProfileFields } from "../src/profile-fields.mjs";

const contact = () => ({ name: "Example Parent", relation: "father", phone: "+91 90000 00000", whatsapp: true, preferred: true });
const draft = (extra = {}) => ({ marital: "never", contacts: [contact()], ...extra });

test("height conversion preserves feet and inches without treating inches as decimal feet", () => {
  assert.equal(feetInchesToCm("5", "9"), 175.26);
  assert.equal(feetInchesToCm("५", "९"), 175.26);
  assert.equal(feetInchesToCm("6", "0"), 182.88);
  assert.deepEqual(cmToFeetInches(182.88), { feet: "6", inches: "0" });
  assert.deepEqual(cmToFeetInches(175.26), { feet: "5", inches: "9" });
});

test("unknown height stays blank and invalid inches cannot silently carry into feet", () => {
  assert.equal(feetInchesToCm("", ""), null);
  assert.deepEqual(cmToFeetInches(null), { feet: "", inches: "" });
  for (const input of [["5", "12"], ["5", "-1"], ["5", "no"], ["", "9"], ["5.5", "0"]]) assert.ok(Number.isNaN(feetInchesToCm(...input)));
  assert.deepEqual(cmToFeetInches(182.879), { feet: "6", inches: "0" });
});

test("sibling summaries preserve unanswered counts versus explicit zero", () => {
  const result = normalizeAdditionalProfileFields(draft({ siblingSummary: { brothersMarried: "", brothersUnmarried: "0", sistersMarried: "२" } }));
  assert.deepEqual(result.siblingSummary, { brothersMarried: null, brothersUnmarried: 0, sistersMarried: 2, sistersUnmarried: null });
  assert.equal(optionalCount(null), null);
  for (const value of ["-1", "0.5", "one", "100"]) assert.ok(validateAdditionalProfileFields(draft({ siblingSummary: { brothersMarried: value } })).includes("brothersMarried"));
});

test("children unknown, none, undisclosed and unanswered remain distinct", () => {
  for (const status of ["", "none", "unknown", "notDisclosed"]) {
    const value = normalizeAdditionalProfileFields(draft({ marital: "divorced", children: { status, count: "2", details: "Old text" } })).children;
    assert.equal(value.status, status);
    assert.equal(value.count, status === "none" ? 0 : null);
    assert.equal(value.details, "");
  }
  assert.equal(normalizeAdditionalProfileFields(draft({ children: { status: "yes", count: "2", details: "Old text" } })).children, null);
});

test("optional child count is valid unanswered but explicit zero is inconsistent with has children", () => {
  assert.deepEqual(validateAdditionalProfileFields(draft({ marital: "widowed", children: { status: "yes", count: "" } })), []);
  assert.ok(validateAdditionalProfileFields(draft({ marital: "widowed", children: { status: "yes", count: "0" } })).includes("childrenCount"));
  assert.ok(validateAdditionalProfileFields(draft({ marital: "divorced", children: { status: "guessed" } })).includes("childrenStatus"));
});

test("event codes retain leading zeroes and require their event source", () => {
  const eventId = { code: "0054", eventName: "Example introduction event", year: "२०२०" };
  assert.deepEqual(validateAdditionalProfileFields(draft({ eventId })), []);
  assert.deepEqual(normalizeAdditionalProfileFields(draft({ eventId })).eventId, { ...eventId, year: "2020" });
  assert.deepEqual(validateAdditionalProfileFields(draft({ eventId: { code: "0054" } })).sort(), ["eventName", "eventYear"]);
  assert.equal(normalizeAdditionalProfileFields(draft({ eventId: { code: "", eventName: "", year: "" } })).eventId, null);
});

test("published contacts are explicit and never inferred from a verification mobile", () => {
  const input = { phone: "+91 90000 00000", name: "Candidate", marital: "never" };
  assert.ok(validateAdditionalProfileFields(input).includes("publishedContacts"));
  assert.deepEqual(normalizeAdditionalProfileFields(input).contacts, []);
});

test("contact lists require one preferred contact and exact custom relationships", () => {
  assert.deepEqual(validateAdditionalProfileFields(draft()), []);
  assert.ok(validateAdditionalProfileFields(draft({ contacts: [{ ...contact(), preferred: false }] })).includes("preferredContact"));
  assert.ok(validateAdditionalProfileFields(draft({ contacts: [contact(), contact()] })).includes("preferredContact"));
  assert.ok(validateAdditionalProfileFields(draft({ contacts: [{ ...contact(), relation: "relative" }] })).includes("contactRelationDetails"));
  assert.deepEqual(validateAdditionalProfileFields(draft({ contacts: [{ ...contact(), relation: "relative", relationDetails: "Mother’s cousin brother" }] })), []);
});

test("contacts cannot smuggle account permissions or executable phone URLs", () => {
  const result = normalizeAdditionalProfileFields(draft({ contacts: [{ ...contact(), accountId: "privileged-account", level: "full", verified: true }] }));
  assert.deepEqual(result.contacts[0], contact());
  assert.ok(validateAdditionalProfileFields(draft({ contacts: [{ ...contact(), phone: "javascript:9000000000" }] })).includes("contactPhone"));
  assert.ok(validateAdditionalProfileFields(draft({ contacts: [null] })).includes("publishedContacts"));
});

test("work location is separate from current residence", () => {
  const result = normalizeAdditionalProfileFields(draft({ city: "Pune", workCity: " Remote / Delhi " }));
  assert.equal(result.workCity, "Remote / Delhi");
  assert.equal("city" in result, false);
});
