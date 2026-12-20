import test from "node:test";
import assert from "node:assert/strict";
import { displayText, formatNumber, formatHeight, formatPhone } from "../src/display.mjs";
import { createInitialState, families, cities } from "../src/domain.mjs";
import { asciiDigits } from "../src/profile-fields.mjs";
import { relationshipLabel } from "../src/i18n.ts";

test("Hindi display covers the existing fictional names and structured profile labels without changing data", () => {
  const state = createInitialState();
  const original = JSON.stringify(state);
  const labels = [
    ...families, ...cities,
    ...state.profiles.flatMap((profile) => [profile.name, profile.city, profile.job, profile.education, profile.company, profile.father, profile.mother, profile.family, profile.samaj]),
    ...state.accounts.map((account) => account.name),
    ...state.nodes.map((person) => person.name),
  ];
  for (const label of labels) {
    assert.match(displayText(label, "hi"), /[\u0900-\u097f]/u, label);
    assert.equal(displayText(label, "en"), label);
  }
  assert.equal(displayText("Ananya Jain", "hi"), "अनन्या जैन");
  assert.equal(displayText("Architect", "hi"), "वास्तुकार");
  assert.equal(JSON.stringify(state), original);
});

test("unreviewed names, prose, identifiers, and existing Hindi retain their exact wording", () => {
  for (const value of ["Aarav Jain II", "A new family name", "Engineer at Architect", "अनुष्का जैन", "ISH-1002", "54", "Zoë & Naman", "  Pune  "]) {
    assert.equal(displayText(value, "hi"), value);
  }
  assert.equal(displayText(undefined, "hi"), "");
});

test("Hindi quantities round-trip to canonical digits without altering IDs or dates", () => {
  for (const value of [0, 28, 165.5, "05", "-2", ".5", "168."]) {
    const text = String(value);
    assert.equal(asciiDigits(formatNumber(value, "hi")), text);
    assert.equal(formatNumber(value, "en"), text);
  }
  assert.equal(formatNumber(28, "hi"), "२८");
  assert.equal(formatNumber(null, "hi"), "");
  for (const value of ["ISH-1002", "2026-12-19", "1e3", "Ananya 28", "५"]) {
    assert.equal(formatNumber(value, "hi"), value);
  }
});

test("height labels show both units, localize quantities and preserve unknown values", () => {
  assert.equal(formatHeight(165, "hi"), "५ फ़ीट ५ इंच (१६५ सेमी)");
  assert.equal(formatHeight(175.26, "hi"), "५ फ़ीट ९ इंच (१७५.२६ सेमी)");
  assert.equal(formatHeight(165, "en"), "5 ft 5 in (165 cm)");
  assert.equal(formatHeight(175.26, "en"), "5 ft 9 in (175.26 cm)");
  assert.equal(formatHeight(176.4, "en"), "5 ft 9 in (176.4 cm)");
  assert.equal(formatHeight(176.53, "en"), "5 ft 10 in (176.53 cm)");
  assert.equal(formatHeight(176.53, "hi"), "५ फ़ीट १० इंच (१७६.५३ सेमी)");
  assert.equal(formatHeight(153.67, "en"), "5 ft 1 in (153.67 cm)");
  assert.equal(formatHeight(161.29, "hi"), "५ फ़ीट ४ इंच (१६१.२९ सेमी)");
  assert.equal(formatHeight(153.669999, "en"), "5 ft 0 in (153.669999 cm)");
  assert.equal(formatHeight(182, "en"), "6 ft 0 in (182 cm)");
  assert.equal(formatHeight(182.879, "en"), "6 ft 0 in (182.879 cm)");
  for (const value of [null, undefined, "", " ", "Unknown", 0, -1, NaN, Infinity]) {
    assert.equal(formatHeight(value, "hi"), "अज्ञात");
    assert.equal(formatHeight(value, "en"), "Unknown");
  }
});

test("phone display preserves spacing and international prefix while leaving URIs untouched", () => {
  const phone = "+91 90000 00001";
  assert.equal(formatPhone(phone, "hi"), "+९१ ९०००० ००००१");
  assert.equal(asciiDigits(formatPhone(phone, "hi")), phone);
  assert.equal(formatPhone(phone, "en"), phone);
  assert.equal(formatPhone("tel:+919000000001", "hi"), "tel:+919000000001");
});

test("relationship labels keep the candidate context and unknown precise relation wording", () => {
  assert.equal(relationshipLabel("hi", "Suresh Jain", "father", "Aarav Jain"), "सुरेश जैन · आरव जैन के पिता");
  assert.equal(relationshipLabel("hi", "Ananya Jain", "self", "Ananya Jain"), "अनन्या जैन · उम्मीदवार");
  assert.equal(relationshipLabel("hi", "New Person", "relative", "Aarav Jain", "Mother’s cousin brother"), "New Person · आरव जैन के Mother’s cousin brother");
  assert.equal(relationshipLabel("en", "New Person", "relative", "Aarav Jain", "Mother’s cousin brother"), "New Person · Mother’s cousin brother of Aarav Jain");
  assert.equal(relationshipLabel("en", "Suresh Jain", "father", "Aarav Jain"), "Suresh Jain · father of Aarav Jain");
});
