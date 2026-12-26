import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createIshaanServer } from "./http.mjs";
import { DEMO_MEMBERS, SCHEMA_VERSION } from "./store.mjs";

function login(store, idOrPhone, name = "Fictional catalogue tester") {
  const phone = DEMO_MEMBERS.find(member => member.id === idOrPhone)?.phone ?? idOrPhone;
  const challenge = store.requestOtp({ phone });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name });
}
async function start(t, options = {}) {
  const api = createIshaanServer({ seed: true, allowDevAuth: true, ...options });
  const base = await api.listen(0);
  t.after(() => api.close());
  const call = async (token, path, body, key, method = body === undefined ? "GET" : "POST") => {
    const response = await fetch(base + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(key === undefined ? {} : { "Idempotency-Key": key }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    assert.equal(response.headers.get("cache-control"), "no-store");
    return { status: response.status, body: await response.json() };
  };
  return { api, base, call };
}
const submissions = "/api/catalogue/submissions";
const decisionPath = id => `${submissions}/${encodeURIComponent(id)}/decision`;
const review = (extra = {}) => ({ action: "create", name: "Example Orchard Parivaar", nameHi: "उदाहरण उपवन परिवार", context: "Fictional locality", note: "Reviewed fictional submission", ...extra });
const count = (store, table) => store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
async function submit(call, token, key = "catalogue_security_submit", input = { name: "Example Orchard Parivaar", note: "Fictional family name" }) {
  const result = await call(token, submissions, input, key);
  assert.equal(result.status, 201, JSON.stringify(result.body));
  return result.body.submission;
}
function assertNoAccountSecrets(value) {
  for (const key of ["phone", "email", "token", "verifiedAt", "verificationMode", "reviewerId", "requesterId", "requester_id", "reviewer_id"])
    assert.equal(JSON.stringify(value).includes(`"${key}":`), false, `Unexpected private field ${key}`);
}

test("catalogue reads require a session but allow setup members without granting reviewer powers", async t => {
  const { api, call } = await start(t);
  const setup = login(api.store, "+19995550870");
  assert.equal((await call(undefined, "/api/catalogue/parivaars")).status, 401);
  assert.equal((await call(setup.token, "/api/me")).body.membership, "setup");
  assert.equal((await call(setup.token, "/api/me")).body.catalogueReviewer, false);
  const entries = await call(setup.token, "/api/catalogue/parivaars");
  assert.equal(entries.status, 200);
  assert.ok(entries.body.items.length >= 4);
  assert.equal(new Set(entries.body.items.map(entry => entry.id)).size, entries.body.items.length);
  assertNoAccountSecrets(entries.body);
  assert.equal((await call(setup.token, "/api/catalogue/review")).status, 403);
  assert.equal((await call(setup.token, "/api/catalogue/reviewers", { accountId: setup.account.id }, "forged_reviewer_role")).status, 404);
  await submit(call, setup.token, "setup_catalogue_submit");
});

test("pending names remain private to their submitter and authorized reviewers until approval", async t => {
  const { api, call } = await start(t);
  const owner = login(api.store, "aarav"), outsider = login(api.store, "ananya"), reviewer = login(api.store, "kavya");
  api.store.catalogue.setReviewer("kavya", true);
  const created = await submit(call, owner.token);
  assert.equal(created.status, "pending");
  assertNoAccountSecrets(created);
  assert.equal(Object.hasOwn(created, "requester"), false);
  assert.equal((await call(outsider.token, submissions)).body.total, 0);
  assert.equal((await call(outsider.token, `/api/catalogue/submissions/${created.id}`)).status, 404);
  assert.equal((await call(outsider.token, decisionPath(created.id), review(), "unauthorized_review")).status, 403);
  assert.equal((await call(owner.token, submissions)).body.items[0].id, created.id);
  const queue = await call(reviewer.token, "/api/catalogue/review?status=pending&limit=1&offset=0");
  assert.equal(queue.status, 200);
  assert.equal(queue.body.total, 1);
  assert.deepEqual(queue.body.items[0].requester, { id: "aarav", name: "Aarav Jain" });
  assertNoAccountSecrets(queue.body);
  const before = (await call(owner.token, "/api/catalogue/parivaars")).body.items;
  assert.equal(before.some(entry => entry.name === created.name), false);
  const decided = await call(reviewer.token, decisionPath(created.id), review(), "catalogue_security_review");
  assert.equal(decided.status, 200, JSON.stringify(decided.body));
  assert.equal(decided.body.submission.status, "approved");
  assert.equal((await call(reviewer.token, "/api/catalogue/review?status=pending")).body.total, 0);
  const own = (await call(owner.token, submissions)).body.items[0];
  assert.equal(own.decision.action, "create");
  assertNoAccountSecrets(own);
  assert.equal((await call(outsider.token, submissions)).body.total, 0);
  assert.ok((await call(outsider.token, "/api/catalogue/parivaars")).body.items.some(entry => entry.id === own.decision.entryId));
});

test("unknown fields, malformed values, placeholder names and ambiguous paging cannot modify the catalogue", async t => {
  const { api, call } = await start(t);
  const member = login(api.store, "aarav"), reviewer = login(api.store, "kavya");
  api.store.catalogue.setReviewer("kavya", true);
  const initial = count(api.store, "parivaar_entries");
  const badInputs = [
    { name: "Example", requesterId: "ananya" }, { name: "Example", status: "approved" }, { name: "Example", catalogueReviewer: true },
    { name: 5 }, { name: " " }, { name: "x".repeat(121) }, { name: "Example\u0000Hidden" }, { name: "Example\u202eHidden" }, { name: "Example\ud800" },
    { name: "Unknown" }, { name: " other " }, { name: "अज्ञात" }, { name: "अन्य" }, { name: "Example", nameHi: [] },
    { name: "Example", targetEntryId: "missing_entry" }, { name: "Example", note: { raw: "injected" } },
  ];
  for (let index = 0; index < badInputs.length; index++) {
    const result = await call(member.token, submissions, badInputs[index], `invalid_catalogue_${index}`);
    assert.equal(result.status, 400, `Input ${index}: ${JSON.stringify(result.body)}`);
  }
  assert.equal((await call(member.token, submissions, { name: "Example" })).status, 400);
  for (const query of ["limit=0", "limit=101", "offset=-1", "offset=0.5", "limit=1&limit=2", "requesterId=ananya", "status=approved"]) {
    assert.equal((await call(member.token, `${submissions}?${query}`)).status, 400, query);
  }
  for (const query of ["status=forged", "status=pending&status=approved", "actorId=aarav", "limit=NaN"]) {
    assert.equal((await call(reviewer.token, `/api/catalogue/review?${query}`)).status, 400, query);
  }
  assert.equal(count(api.store, "catalogue_submissions"), 0);
  assert.equal(count(api.store, "parivaar_entries"), initial);
});

test("review and submission retries are idempotent but cannot bypass changed authorization", async t => {
  const { api, call } = await start(t);
  const member = login(api.store, "aarav"), reviewer = login(api.store, "kavya");
  api.store.catalogue.setReviewer("kavya", true);
  const input = { name: "Example Orchard Parivaar" };
  const created = await submit(call, member.token, "stable_submission_key", input);
  const duplicate = await call(member.token, submissions, input, "stable_submission_key");
  assert.deepEqual(duplicate.body.submission, created);
  assert.equal((await call(member.token, submissions, { name: "Another Example" }, "stable_submission_key")).status, 409);
  assert.equal((await call(member.token, submissions, input, "duplicate_submission_key")).status, 409);
  const accepted = await call(reviewer.token, decisionPath(created.id), review(), "stable_decision_key");
  assert.equal(accepted.status, 200);
  assert.deepEqual((await call(reviewer.token, decisionPath(created.id), review(), "stable_decision_key")).body, accepted.body);
  assert.equal((await call(reviewer.token, decisionPath(created.id), review({ note: "Changed decision" }), "stable_decision_key")).status, 409);
  assert.equal((await call(reviewer.token, decisionPath(created.id), { action: "reject", note: "Later conflicting decision" }, "different_decision_key")).status, 409);
  api.store.catalogue.setReviewer("kavya", false);
  assert.equal((await call(reviewer.token, "/api/me")).body.catalogueReviewer, false);
  assert.equal((await call(reviewer.token, "/api/catalogue/review")).status, 403);
  assert.equal((await call(reviewer.token, decisionPath(created.id), review(), "stable_decision_key")).status, 403);
  assert.equal(count(api.store, "catalogue_decisions"), 1);
});

test("simultaneous reviewer decisions produce one durable result with no orphan catalogue entries", async t => {
  const { api, call } = await start(t);
  const owner = login(api.store, "aarav"), first = login(api.store, "kavya"), second = login(api.store, "rhea");
  api.store.catalogue.setReviewer("kavya", true);
  api.store.catalogue.setReviewer("rhea", true);
  const item = await submit(call, owner.token), initial = count(api.store, "parivaar_entries");
  const attempts = await Promise.all([
    call(first.token, decisionPath(item.id), review({ name: "Example Accepted One" }), "first_concurrent_review"),
    call(second.token, decisionPath(item.id), review({ name: "Example Accepted Two", nameHi: "दूसरा उदाहरण" }), "second_concurrent_review"),
  ]);
  assert.deepEqual(attempts.map(item => item.status).sort(), [200, 409]);
  assert.equal(count(api.store, "catalogue_decisions"), 1);
  assert.equal(count(api.store, "parivaar_entries"), initial + 1);
  assert.deepEqual(api.store.db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("approved aliases cannot steal another canonical or Hindi label and do not merge family identities", async t => {
  const { api, call } = await start(t);
  const owner = login(api.store, "aarav"), reviewer = login(api.store, "kavya");
  api.store.catalogue.setReviewer("kavya", true);
  const entries = (await call(owner.token, "/api/catalogue/parivaars")).body.items;
  const first = entries[0], second = entries[1], initial = entries.length;
  const item = await submit(call, owner.token, "alias_security_submission", { name: "Example Spelling", nameHi: "उदाहरण वर्तनी", targetEntryId: first.id });
  for (const [index, label] of [second.name, second.nameHi].filter(Boolean).entries()) {
    const result = await call(reviewer.token, decisionPath(item.id), { action: "create", name: label, note: "Conflicting spelling" }, `collision_review_${index}`);
    assert.equal(result.status, 409, JSON.stringify(result.body));
  }
  assert.equal(count(api.store, "catalogue_decisions"), 0);
  assert.equal((await call(owner.token, submissions)).body.items[0].status, "pending");
  const accepted = await call(reviewer.token, decisionPath(item.id), { action: "alias", entryId: first.id, note: "Confirmed alias" }, "approved_alias_review");
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  const after = (await call(owner.token, "/api/catalogue/parivaars")).body.items;
  assert.equal(after.length, initial);
  assert.equal(after.find(entry => entry.id === second.id).name, second.name);
  assert.ok(after.find(entry => entry.id === first.id).aliases.includes("Example Spelling"));
  assert.ok(after.find(entry => entry.id === first.id).aliases.includes("उदाहरण वर्तनी"));
});

test("explicit selected family IDs and approved aliases canonicalize while a typo remains an unconfirmed value", async t => {
  const { api, call } = await start(t);
  const owner = login(api.store, "aarav"), reviewer = login(api.store, "kavya");
  api.store.catalogue.setReviewer("kavya", true);
  const first = (await call(owner.token, "/api/catalogue/parivaars")).body.items[0];
  const item = await submit(call, owner.token, "profile_alias_submission", { name: "Example Confirmed Spelling", targetEntryId: first.id });
  assert.equal((await call(reviewer.token, decisionPath(item.id), { action: "alias", entryId: first.id, note: "Confirmed spelling" }, "profile_alias_review")).status, 200);
  const update = input => call(owner.token, "/api/profiles/ISH-1001", input, undefined, "PATCH");
  const alias = await update({ family: "  EXAMPLE  confirmed spelling  " });
  assert.equal(alias.status, 200, JSON.stringify(alias.body));
  assert.equal(alias.body.profile.family, first.name);
  assert.equal(alias.body.profile.familyIds.dada, first.id);
  const typo = await update({ family: "Example Confirmed Speling" });
  assert.equal(typo.status, 200);
  assert.equal(typo.body.profile.family, "Example Confirmed Speling");
  assert.equal(typo.body.profile.familyIds.dada, null);
  const selected = await update({ branches: { dada: "Unconfirmed old spelling", dadi: "Unknown", nana: "Unknown", nani: "Unknown" }, familyIds: { dada: first.id } });
  assert.equal(selected.status, 200);
  assert.equal(selected.body.profile.family, first.name);
  assert.equal(selected.body.profile.branches.dada, first.name);
  for (const familyIds of [{ dada: "missing_entry" }, { forged: first.id }, { dada: 5 }]) {
    assert.equal((await update({ familyIds })).status, 400);
  }
  const fresh = (await call(owner.token, "/api/profiles/ISH-1001")).body.profile;
  assert.equal(fresh.familyIds.dada, first.id);
});

test("a label approved elsewhere while review is pending cannot become an alias of a different family", async t => {
  const { api, call } = await start(t);
  const owner = login(api.store, "aarav"), another = login(api.store, "ananya"), reviewer = login(api.store, "kavya");
  api.store.catalogue.setReviewer("kavya", true);
  const original = (await call(owner.token, "/api/catalogue/parivaars")).body.items[0];
  const proposedAlias = await submit(call, owner.token, "pending_colliding_alias", { name: "Example Shared Label", nameHi: "साझा उदाहरण नाम", targetEntryId: original.id });
  const separatelyProposed = await submit(call, another.token, "pending_separate_family", { name: "Example Different Family", nameHi: "साझा उदाहरण नाम", context: "Different fictional locality" });
  const accepted = await call(reviewer.token, decisionPath(separatelyProposed.id), { action: "create", note: "Confirmed distinct family" }, "accept_distinct_family");
  assert.equal(accepted.status, 200);
  const before = count(api.store, "parivaar_labels");
  const collision = await call(reviewer.token, decisionPath(proposedAlias.id), { action: "alias", entryId: original.id, note: "Attempt to attach shared label" }, "reject_alias_collision");
  assert.equal(collision.status, 409);
  assert.equal(collision.body.error.code, "catalogue_name_exists");
  assert.equal(count(api.store, "parivaar_labels"), before);
  assert.equal((await call(owner.token, submissions)).body.items[0].status, "pending");
  const rejected = await call(reviewer.token, decisionPath(proposedAlias.id), { action: "reject", note: "Needs an unambiguous qualified family name" }, "reject_pending_ambiguity");
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.submission.status, "rejected");
  assert.equal(rejected.body.submission.decision.entryId, null);
  assert.equal((await call(reviewer.token, "/api/catalogue/review?status=rejected")).body.total, 1);
});

test("submission limits remain account-local and retries do not consume new pending slots", async t => {
  let now = Date.UTC(2026, 11, 19);
  const { api, call } = await start(t, { now: () => now });
  const owner = login(api.store, "aarav"), another = login(api.store, "ananya");
  const inputs = Array.from({ length: 21 }, (_, index) => ({ name: `Example Pending Family ${index}` }));
  for (let index = 0; index < 10; index++) await submit(call, owner.token, `pending_limit_${index}`, inputs[index]);
  assert.equal((await call(owner.token, submissions, inputs[10], "pending_rate_limit")).status, 429);
  now += 15 * 60 * 1000;
  for (let index = 10; index < 20; index++) await submit(call, owner.token, `pending_limit_${index}`, inputs[index]);
  assert.equal((await call(owner.token, submissions, inputs[20], "pending_capacity_limit")).status, 409);
  assert.equal((await call(owner.token, submissions, inputs[0], "pending_limit_0")).status, 201);
  await submit(call, another.token, "another_account_pending", inputs[20]);
  const pages = await Promise.all([0, 7, 14].map(offset => call(owner.token, `${submissions}?limit=7&offset=${offset}`)));
  assert.ok(pages.every(page => page.body.total === 20));
  assert.equal(new Set(pages.flatMap(page => page.body.items.map(item => item.id))).size, 20);
  assert.equal((await call(another.token, submissions)).body.total, 1);
  assert.equal(count(api.store, "catalogue_submissions"), 21);
});

async function streamWithChange(api, base, token, path, body, key, change) {
  let arrived;
  const began = new Promise(resolve => { arrived = resolve; });
  api.server.once("request", () => arrived());
  const data = Buffer.from(JSON.stringify(body));
  const completed = new Promise((resolve, reject) => {
    const outgoing = request(base + path, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Content-Length": data.length, "Idempotency-Key": key } }, response => {
      response.resume(); response.once("end", () => resolve(response.statusCode));
    });
    outgoing.once("error", reject);
    outgoing.write(data.subarray(0, 1));
    began.then(() => { change(); outgoing.end(data.subarray(1)); }).catch(reject);
  });
  return completed;
}

test("session expiry while a submission body streams prevents any durable submission", async t => {
  let now = Date.UTC(2026, 11, 19);
  const { api, base, call } = await start(t, { now: () => now });
  const owner = login(api.store, "aarav");
  assert.equal(await streamWithChange(api, base, owner.token, submissions, { name: "Never submitted" }, "stream_expired_submission", () => { now = owner.expiresAt; }), 401);
  assert.equal(count(api.store, "catalogue_submissions"), 0);
  assert.equal((await call(owner.token, "/api/catalogue/parivaars")).status, 401);
});

test("reviewer revocation while a decision body streams prevents catalogue and audit writes", async t => {
  const { api, base, call } = await start(t);
  const owner = login(api.store, "aarav"), reviewer = login(api.store, "kavya");
  api.store.catalogue.setReviewer("kavya", true);
  const item = await submit(call, owner.token), initial = count(api.store, "parivaar_entries");
  assert.equal(await streamWithChange(api, base, reviewer.token, decisionPath(item.id), review(), "stream_revoked_review", () => api.store.catalogue.setReviewer("kavya", false)), 403);
  assert.equal(count(api.store, "catalogue_decisions"), 0);
  assert.equal(count(api.store, "parivaar_entries"), initial);
  assert.equal((await call(owner.token, submissions)).body.items[0].status, "pending");
});

test("schema-six upgrade preserves candidate data and catalogue records and roles survive restarts", async () => {
  const root = resolve(tmpdir()), folder = mkdtempSync(join(root, "ishaan-catalogue-security-"));
  const dbPath = join(folder, "fixture.sqlite");
  let api = createIshaanServer({ dbPath, seed: true, allowDevAuth: true });
  try {
    let base = await api.listen(0);
    const owner = login(api.store, "aarav"), reviewer = login(api.store, "kavya");
    api.store.db.exec("UPDATE profiles SET data=json_remove(data,'$.familyIds');");
    const existingProfiles = api.store.db.prepare("SELECT * FROM profiles ORDER BY id").all();
    api.store.db.exec("DROP TABLE biodata_publications; DROP TABLE biodata_documents; DROP TABLE support_requests; DROP TABLE matchmaker_role_audit; DROP TABLE matchmaker_grants; DROP TABLE catalogue_decisions; DROP TABLE catalogue_submissions; DROP TABLE catalogue_reviewer_audit; DROP TABLE catalogue_reviewers; DROP TABLE parivaar_labels; DROP TABLE parivaar_entries; PRAGMA user_version=6;");
    await api.close(); api = null;
    api = createIshaanServer({ dbPath, allowDevAuth: true }); base = await api.listen(0);
    assert.equal(api.store.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
    const migratedProfiles = api.store.db.prepare("SELECT * FROM profiles ORDER BY id").all();
    for (let index = 0; index < existingProfiles.length; index++) {
      const { familyIds, ...data } = JSON.parse(migratedProfiles[index].data);
      assert.deepEqual({ ...migratedProfiles[index], data: JSON.stringify(data) }, { ...existingProfiles[index] });
      assert.deepEqual(Object.keys(familyIds).sort(), ["dada", "dadi", "nana", "nani"]);
    }
    api.store.catalogue.setReviewer("kavya", true);
    const send = async (path, body, token, key) => {
      const response = await fetch(base + path, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      assert.ok(response.ok, `HTTP ${response.status}`); return response.json();
    };
    const created = (await send(submissions, { name: "Example Persisted Family" }, owner.token, "persisted_submission_key")).submission;
    const decided = (await send(decisionPath(created.id), review({ name: "Example Persisted Family" }), reviewer.token, "persisted_decision_key")).submission;
    const entryId = decided.decision.entryId;
    await api.close(); api = null;
    api = createIshaanServer({ dbPath, seed: true, allowDevAuth: true }); base = await api.listen(0);
    assert.equal((await send("/api/me", undefined, reviewer.token)).catalogueReviewer, true);
    assert.ok((await send("/api/catalogue/parivaars", undefined, owner.token)).items.some(entry => entry.id === entryId));
    const { requester, ...ownDecision } = decided;
    assert.deepEqual((await send(submissions, undefined, owner.token)).items[0], ownDecision);
    assert.deepEqual((await send(decisionPath(created.id), review({ name: "Example Persisted Family" }), reviewer.token, "persisted_decision_key")).submission, decided);
    assert.equal(count(api.store, "catalogue_decisions"), 1);
    assert.deepEqual(api.store.db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    if (api) await api.close();
    assert.ok(resolve(folder).startsWith(join(root, "ishaan-catalogue-security-")));
    rmSync(folder, { recursive: true, force: true });
  }
});
