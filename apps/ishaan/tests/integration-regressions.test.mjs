import test from "node:test";
import assert from "node:assert/strict";
import * as domain from "../src/domain.mjs";
import { feetInchesToCm, normalizeAdditionalProfileFields, validateAdditionalProfileFields } from "../src/profile-fields.mjs";

// These fixtures model form submissions, persisted state and subsequent edits;
// all names and contact values are fictional.
const formDraft = (overrides = {}) => ({
  name: "Fictional Candidate", dob: "1995-03-02", gender: "female", marital: "divorced",
  city: "Pune", workCity: "Remote / Example City", education: "B.Arch", work: "employed",
  height: String(feetInchesToCm("५", "९")), phone: "+19995550251", verified: true,
  primaryDemo: true, formerId: "0054", eventId: { code: "00054", eventName: "Example introduction event", year: "२०२०" },
  siblingSummary: { brothersMarried: "०", brothersUnmarried: "", sistersMarried: "२", sistersUnmarried: "१" },
  children: { status: "yes", count: "१", details: "Example optional note" },
  contacts: [
    { name: "Fictional Father", relation: "father", phone: "+19995550252", preferred: false, whatsapp: false },
    { name: "Fictional Aunt", relation: "relative", relationDetails: "Mother's cousin sister", phone: "+19995550253", preferred: true, whatsapp: true },
  ],
  ...overrides,
});

test("new event fields survive candidate creation, JSON persistence and a later unrelated edit", () => {
  const original = formDraft();
  let state = domain.createCandidate(domain.createInitialState(), original);
  const id = state.representedCandidateId;
  state = domain.migrateState(JSON.parse(JSON.stringify(state)));
  state = domain.updateProfile(state, id, { company: "Example Design Company" });
  const candidate = state.profiles.find((p) => p.id === id);
  assert.equal(candidate.eventId.code, "00054");
  assert.equal(candidate.formerId, "0054");
  assert.equal(candidate.eventId.year, "2020");
  assert.equal(candidate.height, 175.26);
  assert.equal(candidate.workCity, original.workCity);
  assert.equal(candidate.city, "Pune");
  assert.deepEqual(candidate.siblingSummary, { brothersMarried: 0, brothersUnmarried: null, sistersMarried: 2, sistersUnmarried: 1 });
  assert.deepEqual(candidate.children, { status: "yes", count: 1, details: "Example optional note" });
  assert.equal(domain.preferredContact(candidate).relationDetails, "Mother's cousin sister");
  assert.equal(state.nodes.length, domain.createInitialState().nodes.length + 1, "summary counts must not create people");
  assert.equal(candidate.phone, undefined);
  assert.equal(domain.owner(state, id).verificationPhone, original.phone);
});

test("full representative edits published contacts without changing the login identity or claiming recipient access", () => {
  let state = domain.createInitialState();
  const identity = structuredClone(domain.owner(state, "ISH-1001"));
  const recipientIds = domain.recipients(state, "ISH-1001").map((a) => a.id);
  state.activeAccountId = "suresh";
  state = domain.updateProfile(state, "ISH-1001", {
    contacts: formDraft().contacts,
    workCity: "Example City",
    eventId: { code: "00054", eventName: "Example event", year: "2020" },
  });
  assert.deepEqual(domain.owner(state, "ISH-1001"), identity);
  assert.deepEqual(domain.recipients(state, "ISH-1001").map((a) => a.id), recipientIds);
  assert.equal(domain.preferredContact(state.profiles[0]).name, "Fictional Aunt");
  assert.throws(() => domain.updateProfile(state, "ISH-1001", { email: "example@example.invalid", emailVerified: true }), /permission/);
  state = domain.sendPing(state, { requestId: "edited-contact-ping", recipientId: "ananya", toCandidateId: "ISH-1002", templateId: "contact" });
  assert.equal(state.pings.at(-1).senderName, "Suresh Jain");
  assert.equal(state.pings.at(-1).relation, "father");
  assert.equal(state.pings.at(-1).contact.name, "Fictional Aunt");
  assert.notEqual(state.pings.at(-1).contact.phone, identity.verificationPhone);
});

test("editing child status discards hidden detail and does not restore it on later status changes", () => {
  let state = domain.createCandidate(domain.createInitialState(), formDraft());
  const id = state.representedCandidateId;
  state = domain.updateProfile(state, id, { children: { status: "notDisclosed", count: "1", details: "Hidden previous note" } });
  assert.deepEqual(state.profiles.at(-1).children, { status: "notDisclosed", count: null, details: "" });
  state = domain.updateProfile(state, id, { marital: "never" });
  assert.equal(state.profiles.at(-1).children, null);
  state = domain.updateProfile(state, id, { marital: "divorced" });
  assert.deepEqual(state.profiles.at(-1).children, { status: "", count: null, details: "" });
  assert.ok(!JSON.stringify(state.profiles.at(-1)).includes("Hidden previous note"));
});

test("version-one migration preserves activity, graph attribution and draft without inventing identity", () => {
  let old = domain.createInitialState();
  old = domain.sendPing(old, { requestId: "old-ping", recipientId: "ananya", toCandidateId: "ISH-1002", templateId: "interest" });
  old.version = 1;
  old.draft = { name: "Unfinished fictional profile" };
  old.profiles = old.profiles.map(({ workCity, siblingSummary, children, eventId, ...p }) => ({
    ...p, phone: "+19995550900", email: "private@example.invalid", verified: true, emailVerified: true,
    contacts: p.contacts.map(({ preferred, whatsapp, ...c }) => c),
  }));
  delete old.accounts[0].verificationPhone;
  const oldSnapshot = structuredClone(old);
  const migrated = domain.migrateState(old);
  for (const key of ["saved", "pings", "responses", "grants", "nodes", "edges", "draft"]) assert.deepEqual(migrated[key], oldSnapshot[key]);
  assert.deepEqual(old, oldSnapshot, "migration must not alter its input");
  assert.equal(domain.owner(migrated, "ISH-1001").verificationPhone, undefined);
  assert.ok(!JSON.stringify(migrated.profiles).includes("private@example.invalid"));
  assert.ok(!JSON.stringify(migrated.profiles).includes("+19995550900"));
  assert.ok(migrated.profiles.every((p) => p.contacts.filter((c) => c.preferred).length === 1));
  assert.deepEqual(domain.migrateState(JSON.parse(JSON.stringify(migrated))), migrated);
});

test("ambiguous event numbers never merge candidates or replace permanent Ishaan IDs", () => {
  let state = domain.createCandidate(domain.createInitialState(), formDraft());
  const first = state.profiles.at(-1);
  state = domain.createCandidate(state, formDraft({ name: "Another Fictional Candidate", phone: "+19995550254" }));
  const second = state.profiles.at(-1);
  assert.notEqual(first.id, second.id);
  assert.equal(first.eventId.code, second.eventId.code);
  assert.equal(state.profiles.filter((p) => p.eventId?.code === "00054").length, 2);
});

test("historical event search finds code, Hindi digits and source while keeping duplicate codes distinct", () => {
  let state = domain.createCandidate(domain.createInitialState(), formDraft());
  const firstId = state.profiles.at(-1).id;
  state = domain.createCandidate(state, formDraft({
    name: "Second Event Candidate", phone: "+19995550254",
    eventId: { code: "00054", eventName: "Another fictional gathering", year: "2021" },
  }));
  const secondId = state.profiles.at(-1).id;
  state = { ...state, activeAccountId: "aarav", representedCandidateId: "ISH-1001" };
  const ids = (query) => domain.searchProfiles(state, {}, query).map((p) => p.id).sort();
  assert.deepEqual(ids("00054"), [firstId, secondId].sort());
  assert.deepEqual(ids("०००५४"), [firstId, secondId].sort());
  assert.deepEqual(ids("Example introduction event"), [firstId]);
  assert.deepEqual(ids("2020"), [firstId]);
  assert.deepEqual(ids("२०२१"), [secondId]);
  assert.equal(state.profiles.find((p) => p.id === firstId).eventId.code, "00054");
  assert.equal(state.profiles.find((p) => p.id === secondId).eventId.code, "00054");
});

test("native numeric inputs preserve fractional inches and explicit unknown counts through save", () => {
  const original = formDraft({ height: String(feetInchesToCm("५", "९.५")), children: { status: "unknown", count: "", details: "" } });
  const normalized = { ...original, ...normalizeAdditionalProfileFields(original) };
  const result = domain.createCandidate(domain.createInitialState(), normalized).profiles.at(-1);
  assert.equal(result.height, 176.53);
  assert.deepEqual(result.children, { status: "unknown", count: null, details: "" });
  assert.equal(result.siblingSummary.brothersMarried, 0);
  assert.equal(result.siblingSummary.brothersUnmarried, null);
});

test("published contacts require an explicit country prefix and normalize Hindi digits without guessing a country", () => {
  const contact = formDraft().contacts[1];
  for (const phone of ["9995550359", "९९९५५५०३५९", "+00000000000"]) {
    assert.ok(validateAdditionalProfileFields(formDraft({ contacts: [{ ...contact, phone }] })).includes("contactPhone"), `must reject ambiguous or invalid country prefix: ${phone}`);
  }
  const input = formDraft({ contacts: [{ ...contact, phone: "+१ (९९९) ५५५-०३५९" }] });
  assert.deepEqual(validateAdditionalProfileFields(input), []);
  const normalized = normalizeAdditionalProfileFields(input);
  assert.equal(normalized.contacts[0].phone.replace(/[ ()-]/g, ""), "+19995550359");
});
