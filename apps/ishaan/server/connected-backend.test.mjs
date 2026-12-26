import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IshaanStore, DEMO_MEMBERS, SCHEMA_VERSION } from "./store.mjs";
import { createIshaanServer } from "./http.mjs";

const bad = (code) => (error) => error?.code === code;
const ping = (requestId, recipientId = "ananya") => ({ fromCandidateId: "ISH-1001", toCandidateId: "ISH-1002", recipientId, templateId: "interest", requestId });
function login(store, phone, name = "Fictional helper") {
  const challenge = store.requestOtp({ phone });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name });
}

test("connected me returns only owned/approved profiles with executable capabilities", () => {
  const store = new IshaanStore({ seed: true, allowDevAuth: true });
  try {
    assert.deepEqual(store.me("aarav").represented.map((r) => r.profile.id), ["ISH-1001"]);
    assert.deepEqual(store.me("aarav").represented[0].permissions, { edit: true, send: true, publish: true, approve: true });
    assert.equal(store.me("aarav").represented[0].level, "candidate");
    assert.deepEqual(store.me("suresh").represented[0].permissions, { edit: true, send: true, publish: false, approve: false });
    assert.deepEqual(store.me("rekha").represented[0].permissions, { edit: false, send: false, publish: false, approve: false });
    const helper = login(store, "+19995550301").account.id;
    const request = store.requestManager(helper, "ISH-1001", { relation: "relative", relationDetails: "Father's cousin", level: "restricted" }).grant;
    assert.deepEqual(store.me(helper).represented, []);
    assert.equal(store.me(helper).membership, "setup");
    store.decideGrant("aarav", request.id, { level: "restricted", status: "approved" });
    assert.equal(store.me(helper).represented[0].relationDetails, "Father's cousin");
    store.updateProfile("aarav", "ISH-1001", { status: "paused" });
    assert.equal(store.me(helper).represented[0].permissions.send, false);
    store.decideGrant("aarav", request.id, { level: "restricted", status: "revoked" });
    assert.deepEqual(store.me(helper).represented, []);
    assert.equal(store.me(helper).membership, "setup");
    for (const member of DEMO_MEMBERS) assert.ok(!JSON.stringify(store.me("aarav")).includes(member.phone));
  } finally { store.close(); }
});

test("interest context matches direct and representative ping audiences without exposing history", () => {
  const store = new IshaanStore({ seed: true });
  try {
    const direct = store.interestContext("aarav", "ISH-1002", { fromCandidateId: "ISH-1001" });
    assert.equal(direct.remaining, 3);
    assert.equal(direct.canSend, true);
    assert.deepEqual(direct.recipients.find((r) => r.id === "ananya").audience.map((a) => a.id).sort(), ["aarav", "ananya"]);
    const sent = store.send("aarav", ping("context-private-1"));
    assert.deepEqual(sent.ping.audience, direct.recipients.find((r) => r.id === "ananya").audience);
    const parent = store.interestContext("suresh", "ISH-1002", { fromCandidateId: "ISH-1001" });
    assert.equal(parent.remaining, 2);
    assert.ok(!JSON.stringify(parent).includes(sent.ping.id));
    assert.equal(store.listPings("suresh").items.length, 0);
    const parentSent = store.send("suresh", ping("context-family-1", "neeta"));
    assert.deepEqual(parentSent.ping.audience, parent.recipients.find((r) => r.id === "neeta").audience);
    const reader = store.interestContext("rekha", "ISH-1002", { fromCandidateId: "ISH-1001" });
    assert.equal(reader.canSend, false);
    assert.equal(reader.remaining, 1);
    store.send("aarav", ping("context-third-1"));
    assert.equal(store.interestContext("suresh", "ISH-1002", { fromCandidateId: "ISH-1001" }).canSend, false);
    assert.equal(store.interestContext("ananya", "ISH-1001", { fromCandidateId: "ISH-1002" }).remaining, 3);
  } finally { store.close(); }
});

test("interest context rejects unapproved source and inactive targets, reflects closed/paused source", () => {
  const store = new IshaanStore({ seed: true, allowDevAuth: true });
  try {
    assert.throws(() => store.interestContext("suresh", "ISH-1002", { fromCandidateId: "ISH-1003" }), bad("permission"));
    assert.throws(() => store.interestContext("aarav", "ISH-1001", { fromCandidateId: "ISH-1001" }), bad("same_candidate"));
    const setup = login(store, "+19995550302").account.id;
    assert.throws(() => store.interestContext(setup, "ISH-1002", { fromCandidateId: "ISH-1001" }), bad("candidate_or_approved_link_required"));
    store.updateProfile("ananya", "ISH-1002", { status: "paused" });
    assert.throws(() => store.interestContext("aarav", "ISH-1002", { fromCandidateId: "ISH-1001" }), bad("not_found"));
    store.updateProfile("ananya", "ISH-1002", { status: "active" });
    store.updateProfile("aarav", "ISH-1001", { status: "paused" });
    assert.equal(store.interestContext("suresh", "ISH-1002", { fromCandidateId: "ISH-1001" }).canSend, false);
    store.updateProfile("aarav", "ISH-1001", { status: "active" });
    const sent = store.send("aarav", ping("context-decline-1"));
    store.respond("ananya", sent.ping.id, { response: "declined" });
    const closed = store.interestContext("suresh", "ISH-1002", { fromCandidateId: "ISH-1001" });
    assert.equal(closed.closed, true);
    assert.equal(closed.remaining, 2);
    assert.equal(closed.canSend, false);
  } finally { store.close(); }
});

test("precise relationship details are shown before send and retained after grant edits", () => {
  const store = new IshaanStore({ seed: true, allowDevAuth: true });
  try {
    const helper = login(store, "+19995550303", "Fictional Cousin").account.id;
    const target = login(store, "+19995550304", "Fictional Aunt").account.id;
    const request = store.requestManager(helper, "ISH-1001", { relation: "relative", relationDetails: "Mother's cousin brother", level: "restricted" }).grant;
    const targetRequest = store.requestManager(target, "ISH-1002", { relation: "relative", relationDetails: "Father's sister", level: "restricted" }).grant;
    store.decideGrant("aarav", request.id, { status: "approved", level: "restricted" });
    store.decideGrant("ananya", targetRequest.id, { status: "approved", level: "restricted" });
    const context = store.interestContext(helper, "ISH-1002", { fromCandidateId: "ISH-1001" });
    assert.equal(context.sender.relationDetails, "Mother's cousin brother");
    assert.equal(context.recipients.find((r) => r.id === target).relationDetails, "Father's sister");
    assert.equal(store.getProfile("aarav", "ISH-1002").recipients.find((r) => r.id === target).relationDetails, "Father's sister");
    const sent = store.send(helper, ping("precise-relation-1", target));
    assert.equal(sent.ping.relationDetails, "Mother's cousin brother");
    assert.equal(sent.ping.recipientRelationDetails, "Father's sister");
    store.decideGrant("aarav", request.id, { status: "revoked", level: "restricted" });
    store.requestManager(helper, "ISH-1001", { relation: "relative", relationDetails: "Maternal cousin uncle", level: "restricted" });
    store.decideGrant("aarav", request.id, { status: "approved", level: "restricted" });
    assert.equal(store.interestContext(helper, "ISH-1002", { fromCandidateId: "ISH-1001" }).sender.relationDetails, "Maternal cousin uncle");
    assert.equal(store.listPings(helper).items[0].relationDetails, "Mother's cousin brother");
  } finally { store.close(); }
});

test("saved profiles are private, idempotent, current-visibility checked, and do not use pings", () => {
  const store = new IshaanStore({ seed: true, allowDevAuth: true });
  try {
    assert.deepEqual(store.setSaved("suresh", "ISH-1002", { saved: true }), { candidateId: "ISH-1002", saved: true });
    store.setSaved("suresh", "ISH-1002", { saved: true });
    assert.equal(store.listSaved("suresh").items.length, 1);
    assert.equal(store.listSaved("aarav").items.length, 0);
    assert.equal(store.listSaved("neeta").items.length, 0);
    assert.equal(store.interestContext("suresh", "ISH-1002", { fromCandidateId: "ISH-1001" }).remaining, 3);
    store.updateProfile("ananya", "ISH-1002", { status: "paused" });
    assert.equal(store.listSaved("suresh").items.length, 0);
    assert.throws(() => store.setSaved("suresh", "ISH-1002", { saved: false }), bad("not_found"));
    store.setSaved("neeta", "ISH-1002", { saved: true });
    assert.equal(store.listSaved("neeta").items.length, 1);
    store.updateProfile("ananya", "ISH-1002", { status: "active" });
    assert.equal(store.listSaved("suresh").items.length, 1);
    store.setSaved("suresh", "ISH-1002", { saved: false });
    store.setSaved("suresh", "ISH-1002", { saved: false });
    assert.equal(store.listSaved("suresh").items.length, 0);
    assert.throws(() => store.setSaved("aarav", "ISH-1002", { saved: "true" }), bad("validation"));
    assert.throws(() => store.listSaved("aarav", { accountId: "neeta" }), bad("unknown_fields"));
    const setup = login(store, "+19995550305").account.id;
    assert.throws(() => store.listSaved(setup), bad("candidate_or_approved_link_required"));
    assert.throws(() => store.setSaved(setup, "ISH-1002", { saved: true }), bad("candidate_or_approved_link_required"));
    store.decideGrant("ananya", "g3", { status: "revoked", level: "full" });
    assert.throws(() => store.listSaved("neeta"), bad("candidate_or_approved_link_required"));
  } finally { store.close(); }
});

test("candidate approval and publication succeed together or leave both unchanged", () => {
  const store = new IshaanStore({ seed: true, allowDevAuth: true });
  try {
    const helper = login(store, "+19995550306").account.id;
    store.updateProfile("aarav", "ISH-1001", { status: "paused" });
    const request = store.requestManager(helper, "ISH-1001", { relation: "mama", level: "restricted" }).grant;
    assert.throws(() => store.decideGrant("suresh", request.id, { status: "approved", level: "full", publish: true }), bad("permission"));
    assert.throws(() => store.decideGrant("aarav", request.id, { status: "declined", level: "restricted", publish: true }), bad("publish_requires_approval"));
    const stored = store.db.prepare("SELECT data FROM profiles WHERE id='ISH-1001'").get().data;
    store.db.prepare("UPDATE profiles SET data=? WHERE id='ISH-1001'").run(JSON.stringify({ ...JSON.parse(stored), contacts: [] }));
    assert.throws(() => store.decideGrant("aarav", request.id, { status: "approved", level: "restricted", publish: true }), bad("validation"));
    assert.equal(store.listGrants(helper).items[0].status, "pending");
    assert.equal(store.db.prepare("SELECT status FROM profiles WHERE id='ISH-1001'").get().status, "paused");
    store.db.prepare("UPDATE profiles SET data=? WHERE id='ISH-1001'").run(stored);
    store.decideGrant("aarav", request.id, { status: "approved", level: "restricted", publish: true });
    assert.equal(store.listGrants(helper).items[0].status, "approved");
    assert.equal(store.getProfile(helper, "ISH-1001").profile.status, "active");
    assert.equal(store.me(helper).represented[0].permissions.send, true);
  } finally { store.close(); }
});

test("v1 migration retains accounts, sessions, grants, IDs, private pings and quotas", () => {
  const folder = mkdtempSync(join(tmpdir(), "ishaan-migration-")), dbPath = join(folder, "test.sqlite");
  let store = new IshaanStore({ dbPath, seed: true, allowDevAuth: true });
  try {
    const auth = login(store, DEMO_MEMBERS[0].phone);
    const sent = store.send("aarav", ping("migration-private-1"));
    const oldProfiles = store.db.prepare("SELECT * FROM profiles ORDER BY id").all();
    // Remove the later tables to reproduce the released v1 schema while retaining its records.
    store.db.exec(`
      UPDATE pings SET data=json_remove(data,'$.relationDetails','$.recipientRelationDetails');
      UPDATE idempotency SET response=json_remove(response,'$.ping.relationDetails','$.ping.recipientRelationDetails') WHERE operation='sendPing';
      DROP TABLE biodata_publications; DROP TABLE biodata_documents; DROP TABLE support_requests;
      DROP TABLE matchmaker_role_audit;
      DROP TABLE matchmaker_grants;
      DROP TABLE catalogue_decisions;
      DROP TABLE catalogue_submissions;
      DROP TABLE catalogue_reviewer_audit;
      DROP TABLE catalogue_reviewers;
      DROP TABLE parivaar_labels;
      DROP TABLE parivaar_entries;
      DROP TABLE ping_replies;
      DROP TABLE reply_threads;
      DROP TABLE notification_reads;
      DROP TABLE family_history;
      DROP TABLE family_confirmations;
      DROP TABLE family_relationships;
      DROP TABLE family_people;
      DROP TABLE profile_media;
      DROP TABLE saved_profiles;
      PRAGMA user_version=1;
    `);
    store.close();
    store = new IshaanStore({ dbPath, allowDevAuth: true });
    assert.equal(store.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
    assert.equal(store.authenticate(auth.token), "aarav");
    assert.deepEqual(store.db.prepare("SELECT * FROM profiles ORDER BY id").all(), oldProfiles);
    assert.equal(store.me("suresh").represented[0].level, "full");
    assert.equal(store.listPings("aarav").items[0].id, sent.ping.id);
    assert.equal(store.listPings("suresh").items.length, 0);
    assert.equal(store.interestContext("suresh", "ISH-1002", { fromCandidateId: "ISH-1001" }).remaining, 2);
    assert.deepEqual(store.send("aarav", ping("migration-private-1")), sent);
    store.setSaved("aarav", "ISH-1002", { saved: true });
    store.close();
    store = new IshaanStore({ dbPath });
    assert.equal(store.listSaved("aarav").items[0].id, "ISH-1002");
    assert.equal(store.db.prepare("SELECT value FROM counters WHERE name='candidate'").get().value, 1007);
  } finally { store.close(); rmSync(folder, { recursive: true, force: true }); }
});

test("connected HTTP contracts expose only the signed-in person's context", async () => {
  const api = createIshaanServer({ seed: true, allowDevAuth: true }), base = await api.listen(0);
  const token = login(api.store, DEMO_MEMBERS[7].phone).token;
  async function call(path, body) {
    const result = await fetch(base + path, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: result.status, data: await result.json() };
  }
  try {
    const me = await call("/api/me");
    assert.equal(me.data.represented[0].profile.id, "ISH-1001");
    const preview = await call("/api/profiles/ISH-1002/interest-context?fromCandidateId=ISH-1001");
    assert.equal(preview.status, 200);
    assert.equal(preview.data.sender.id, "suresh");
    assert.equal(preview.data.sender.relation, "father");
    assert.equal((await call("/api/saved/ISH-1002", { saved: true })).status, 200);
    assert.equal((await call("/api/saved")).data.items[0].id, "ISH-1002");
    assert.equal((await call("/api/saved?accountId=aarav")).status, 400);
    assert.equal((await call("/api/profiles/ISH-1002/interest-context?fromCandidateId=ISH-1003")).status, 403);
  } finally { await api.close(); }
});
