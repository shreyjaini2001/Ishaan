import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { createIshaanServer } from "./http.mjs";
import { createApiClient, IshaanApiError } from "../src/api-client.mjs";
import { DEMO_MEMBERS } from "./store.mjs";
import { fictionalPhoto } from "./test-fixtures/media.mjs";
import { feetInchesToCm, normalizeAdditionalProfileFields, validateAdditionalProfileFields } from "../src/profile-fields.mjs";

const expectedError = (status, code) => (error) => error instanceof IshaanApiError && error.status === status && error.code === code;
const submission = (overrides = {}) => {
  const input = {
    name: "Fictional API Candidate", dob: "1995-03-02", gender: "female", marital: "divorced",
    city: "Pune", workCity: "Remote / Example City", education: "B.Arch", work: "employed", height: feetInchesToCm("५", "९"), status: "paused",
    formerId: "0054", eventId: { code: "00054", eventName: "Example introduction event", year: "२०२०" },
    siblingSummary: { brothersMarried: "०", brothersUnmarried: "", sistersMarried: "२", sistersUnmarried: "१" },
    children: { status: "yes", count: "१", details: "Example optional note" },
    contacts: [
      { name: "Fictional Father", relation: "father", phone: "+19995550352", preferred: false, whatsapp: false },
      { name: "Fictional Aunt", relation: "relative", relationDetails: "Mother's cousin sister", phone: "+19995550353", preferred: true, whatsapp: true },
    ],
    ...overrides,
  };
  assert.deepEqual(validateAdditionalProfileFields(input), []);
  return { ...input, ...normalizeAdditionalProfileFields(input) };
};
async function authenticatedClient(baseUrl, memberOrPhone, name = "Fictional API Member") {
  const phone = DEMO_MEMBERS.find((member) => member.id === memberOrPhone)?.phone ?? memberOrPhone;
  const client = createApiClient({ baseUrl });
  const challenge = await client.requestOtp(phone);
  assert.equal(typeof challenge.devCode, "string", "development code must be explicit; no SMS is implied");
  const result = await client.verifyOtp(challenge.challengeId, challenge.devCode, name);
  assert.equal(result.token, undefined, "adapter must retain bearer token in memory rather than return it to UI");
  assert.equal(client.hasSession(), true);
  return client;
}
async function fixture(t, options = {}) {
  const api = createIshaanServer({ dbPath: ":memory:", allowDevAuth: true, seed: true, ...options });
  t.after(() => api.close());
  return { api, baseUrl: await api.listen(0) };
}
async function publishWithPersonalPhoto(client, id) {
  await client.uploadProfileMedia(id, "photo", fictionalPhoto(20).toString("base64"), { category: "personal" });
  await client.updateProfile(id, { status: "active" });
}

test("real API adapter creates, retrieves and edits a normalized event form without losing meaning", async (t) => {
  const { baseUrl } = await fixture(t);
  const client = await authenticatedClient(baseUrl, "+19995550351");
  const input = submission();
  const created = await client.createProfile(input, "integration-create-01");
  const replay = await client.createProfile(input, "integration-create-01");
  assert.deepEqual(created, replay);
  const id = created.profile.id;
  await publishWithPersonalPhoto(client, id);
  await client.updateProfile(id, { company: "Example Studio" });
  const { profile, recipients } = await client.getProfile(id);
  assert.equal(profile.eventId.code, "00054");
  assert.equal(profile.formerId, "0054");
  assert.equal(profile.height, 175.26);
  assert.equal(profile.workCity, "Remote / Example City");
  assert.deepEqual(profile.siblingSummary, { brothersMarried: 0, brothersUnmarried: null, sistersMarried: 2, sistersUnmarried: 1 });
  assert.deepEqual(profile.children, { status: "yes", count: 1, details: "Example optional note" });
  assert.equal(profile.contacts.find((c) => c.preferred).relationDetails, "Mother's cousin sister");
  assert.equal(recipients.length, 1, "named published relatives are not approved recipient accounts");
  assert.equal(recipients[0].relation, "self");
  assert.ok(!JSON.stringify(profile).includes("+19995550351"));
  const viewer = await authenticatedClient(baseUrl, "aarav");
  const found = await viewer.listProfiles({ q: "0054", city: "Pune" });
  assert.ok(found.items.some((p) => p.id === id));
  assert.ok(!JSON.stringify(found).includes("+19995550351"));
});

test("a representative uses own session, edits published contacts, and cannot alter candidate login details", async (t) => {
  const { baseUrl } = await fixture(t);
  const candidate = await authenticatedClient(baseUrl, "aarav"), parent = await authenticatedClient(baseUrl, "suresh");
  const before = await candidate.me();
  await parent.updateProfile("ISH-1001", { contacts: submission().contacts, workCity: "Example City" });
  const changed = await parent.getProfile("ISH-1001");
  assert.equal(changed.profile.contacts.find((c) => c.preferred).name, "Fictional Aunt");
  const after = await candidate.me();
  for (const key of ["account", "membership", "grants"]) assert.deepEqual(after[key], before[key]);
  const represented = after.represented.find((entry) => entry.profile.id === "ISH-1001");
  assert.equal(represented.profile.workCity, "Example City");
  assert.equal(represented.profile.contacts.find((contact) => contact.preferred).name, "Fictional Aunt");
  await assert.rejects(parent.updateProfile("ISH-1001", { phone: "+19995550355" }), expectedError(400, "unknown_fields"));
  const sent = await parent.sendPing({ fromCandidateId: "ISH-1001", toCandidateId: "ISH-1002", recipientId: "neeta", templateId: "contact", requestId: "integration-parent-contact" });
  assert.equal(sent.ping.senderId, "suresh");
  assert.equal(sent.ping.senderName, "Suresh Jain");
  assert.equal(sent.ping.relation, "father");
  assert.equal(sent.ping.contact.name, "Fictional Aunt");
  assert.equal((await candidate.listPings()).items.length, 1);
});

test("real sessions enforce private versus family exchange visibility and shared retry-safe quota", async (t) => {
  const { baseUrl } = await fixture(t);
  const candidate = await authenticatedClient(baseUrl, "aarav"), parent = await authenticatedClient(baseUrl, "suresh"), recipient = await authenticatedClient(baseUrl, "ananya"), recipientParent = await authenticatedClient(baseUrl, "neeta");
  const payload = (requestId, recipientId = "ananya") => ({ fromCandidateId: "ISH-1001", toCandidateId: "ISH-1002", recipientId, templateId: "interest", requestId });
  const direct = await candidate.sendPing(payload("integration-private-1"));
  assert.equal((await parent.listPings()).items.length, 0);
  assert.equal((await recipientParent.listPings()).items.length, 0);
  const family = await parent.sendPing(payload("integration-family-1", "neeta"));
  assert.deepEqual((await parent.listPings()).items.map((p) => p.id), [family.ping.id]);
  assert.equal((await recipient.listPings()).items.length, 2);
  const third = await candidate.sendPing(payload("integration-private-2"));
  assert.equal(third.remaining, 0);
  assert.deepEqual(await candidate.sendPing(payload("integration-private-2")), third);
  await assert.rejects(parent.sendPing(payload("integration-limit-1", "neeta")), expectedError(409, "quota"));
  await assert.rejects(recipientParent.respondPing(direct.ping.id, "interested"), expectedError(404, "not_found"));
  await recipient.respondPing(direct.ping.id, "later");
  await candidate.logout();
  assert.equal(candidate.hasSession(), false);
  await assert.rejects(candidate.listPings(), expectedError(401, "authentication_required"));
});

test("child detail is cleared by API edits when the visible answer no longer asks for it", async (t) => {
  const { baseUrl } = await fixture(t);
  const client = await authenticatedClient(baseUrl, "+19995550356");
  const { profile } = await client.createProfile(submission(), "integration-child-01");
  await client.updateProfile(profile.id, { children: { status: "notDisclosed", count: null, details: "Prior note must not persist" } });
  assert.deepEqual((await client.getProfile(profile.id)).profile.children, { status: "notDisclosed", count: null, details: "" });
  await client.updateProfile(profile.id, { marital: "never" });
  assert.equal((await client.getProfile(profile.id)).profile.children, null);
  await client.updateProfile(profile.id, { marital: "divorced" });
  assert.ok(!JSON.stringify(await client.getProfile(profile.id)).includes("Prior note must not persist"));
});

test("Hindi published phone digits cross the form and HTTP boundary with explicit country prefix", async (t) => {
  const { baseUrl } = await fixture(t);
  const client = await authenticatedClient(baseUrl, "+19995550359");
  const input = submission({ contacts: [{ name: "Fictional Parent", relation: "mother", phone: "+१ (९९९) ५५५-०३६०", preferred: true, whatsapp: true }] });
  const { profile } = await client.createProfile(input, "integration-hindi-contact");
  assert.equal(profile.contacts[0].phone, "+19995550360");
  assert.equal(profile.contacts[0].whatsapp, true);
  await assert.rejects(client.updateProfile(profile.id, { contacts: [{ ...input.contacts[0], phone: "9995550360" }] }), expectedError(400, "invalid_phone"));
  assert.equal((await client.getProfile(profile.id)).profile.contacts[0].phone, "+19995550360");
});

test("HTTP event search supports Hindi queries and qualified sources without merging repeated historical codes", async (t) => {
  const { baseUrl } = await fixture(t);
  const first = await authenticatedClient(baseUrl, "+19995550361");
  const second = await authenticatedClient(baseUrl, "+19995550362");
  const firstId = (await first.createProfile(submission(), "integration-event-source-1")).profile.id;
  const secondId = (await second.createProfile(submission({ name: "Second Fictional API Candidate", eventId: { code: "00054", eventName: "Another fictional gathering", year: "२०२१" } }), "integration-event-source-2")).profile.id;
  await publishWithPersonalPhoto(first, firstId);
  await publishWithPersonalPhoto(second, secondId);
  const viewer = await authenticatedClient(baseUrl, "aarav");
  const ids = async (query) => (await viewer.listProfiles({ q: query })).items.map((p) => p.id).sort();
  assert.deepEqual(await ids("00054"), [firstId, secondId].sort());
  assert.deepEqual(await ids("०००५४"), [firstId, secondId].sort());
  assert.deepEqual(await ids("Example introduction event"), [firstId]);
  assert.deepEqual(await ids("2020"), [firstId]);
  assert.deepEqual(await ids("२०२१"), [secondId]);
  assert.equal((await viewer.getProfile(firstId)).profile.eventId.code, "00054");
  assert.equal((await viewer.getProfile(secondId)).profile.eventId.code, "00054");
});

test("HTTP service restart preserves published fields, approved access and exchange history", async () => {
  const parentFolder = resolve(tmpdir()), folder = mkdtempSync(join(parentFolder, "ishaan-client-integration-")), dbPath = join(folder, "integration.sqlite");
  let api = createIshaanServer({ dbPath, allowDevAuth: true, seed: true });
  try {
    let baseUrl = await api.listen(0);
    let candidate = await authenticatedClient(baseUrl, "+19995550357");
    const { profile } = await candidate.createProfile(submission(), "integration-durable-profile");
    await publishWithPersonalPhoto(candidate, profile.id);
    let manager = await authenticatedClient(baseUrl, "+19995550358");
    const { grant } = await manager.requestManager(profile.id, { relation: "mausi", level: "restricted" });
    await candidate.decideGrant(grant.id, { status: "approved", level: "restricted" });
    const ping = { fromCandidateId: profile.id, toCandidateId: "ISH-1001", recipientId: "suresh", templateId: "interest", requestId: "integration-durable-ping" };
    const sent = await manager.sendPing(ping);
    await api.close();
    api = createIshaanServer({ dbPath, allowDevAuth: true, seed: true });
    baseUrl = await api.listen(0);
    candidate = await authenticatedClient(baseUrl, "+19995550357");
    manager = await authenticatedClient(baseUrl, "+19995550358");
    assert.equal((await candidate.getProfile(profile.id)).profile.eventId.code, "00054");
    assert.equal((await manager.listGrants()).items.find((g) => g.id === grant.id).status, "approved");
    assert.deepEqual(await manager.sendPing(ping), sent);
    assert.equal((await candidate.listPings()).items.length, 1);
    assert.equal((await manager.listPings()).items.length, 1);
  } finally {
    await api.close();
    const resolved = resolve(folder);
    assert.equal(dirname(resolved), parentFolder);
    assert.ok(basename(resolved).startsWith("ishaan-client-integration-"));
    rmSync(resolved, { recursive: true, force: true });
  }
});
