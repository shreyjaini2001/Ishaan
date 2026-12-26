import test from "node:test";
import assert from "node:assert/strict";
import { request as requestHttp } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createIshaanServer } from "./http.mjs";
import { DEMO_MEMBERS, SCHEMA_VERSION } from "./store.mjs";
import { fictionalPhoto } from "./test-fixtures/media.mjs";

const people = "/api/family/people", links = "/api/family/relationships";
const pathTo = (from, to, options = {}) => `/api/family/path?${new URLSearchParams({ from, to, ...options })}`;

async function setup(t, options = {}) {
  const api = createIshaanServer({ allowDevAuth: true, seed: true, ...options });
  const base = await api.listen(0);
  let running = true, sequence = 0;
  const close = async () => { if (running) { running = false; await api.close(); } };
  t.after(close);
  const call = async (expected, token, method, path, body, key) => {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    assert.ok((Array.isArray(expected) ? expected : [expected]).includes(response.status), `${method} ${path} returned ${response.status}: ${JSON.stringify(data.error ?? {})}`);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return data;
  };
  const login = async (person) => {
    const phone = DEMO_MEMBERS.find((member) => member.id === person)?.phone ?? person;
    const { challengeId, devCode } = await call(200, null, "POST", "/api/dev/otp/request", { phone });
    return (await call(200, null, "POST", "/api/dev/otp/verify", { challengeId, code: devCode, name: "Fictional Family Tester" })).token;
  };
  const candidate = async (token, candidateId = "ISH-1001") => {
    const list = await call(200, token, "GET", `${people}?candidateId=${candidateId}`);
    const person = list.items.find((item) => item.candidateId === candidateId);
    assert.ok(person, `Missing candidate person ${candidateId}`);
    return person;
  };
  const addPerson = async (token, fields = {}, key = `family_person_${++sequence}`) => (await call(201, token, "POST", people, {
    originCandidateId: "ISH-1001", name: "Fictional Relative", city: "Pune", lifeStatus: "unknown", ...fields,
  }, key)).person;
  const addLink = async (token, from, to, relation = "parent", fields = {}, key = `family_link_${++sequence}`) => (await call(201, token, "POST", links, {
    originCandidateId: "ISH-1001", fromPersonId: from.id, toPersonId: to.id, relation, ...fields,
  }, key)).relationship;
  const decide = async (token, id, action, expected = 200) => call(expected, token, "POST", `${links}/${id}/decision`, { action });
  return { api, base, call, login, candidate, addPerson, addLink, decide, close };
}

test("family suggestions preserve separate identities and never infer parents or expose sign-in contacts", async (t) => {
  const { call, login, candidate, addPerson, addLink } = await setup(t);
  const owner = await login("aarav"), member = await login("ananya"), setupOnly = await login("+19995550761");
  await call(401, null, "GET", people);
  await call(403, setupOnly, "GET", people);
  const self = await candidate(owner);
  assert.equal((await call(200, owner, "GET", `${people}/${self.id}`)).relationships.length, 0, "Profile parent names must not create graph assertions");
  const first = await addPerson(owner, { name: "Fictional Same Name", lifeStatus: "deceased" });
  const second = await addPerson(owner, { name: "Fictional Same Name", city: "Indore" });
  assert.notEqual(first.id, second.id);
  assert.equal(first.candidateId, null);
  assert.equal(first.lifeStatus, "deceased");
  assert.equal(first.canEdit, true);
  await addLink(owner, self, first, "father", { parentKind: "biological" });
  const list = await call(200, member, "GET", `${people}?q=Fictional%20Same%20Name&limit=1`);
  assert.equal(list.total, 2);
  assert.equal(list.items.length, 1);
  const next = await call(200, member, "GET", `${people}?q=Fictional%20Same%20Name&limit=1&offset=1`);
  assert.notEqual(list.items[0].id, next.items[0].id);
  const detail = await call(200, member, "GET", `${people}/${first.id}`);
  assert.equal(detail.relationships.length, 1);
  assert.equal(detail.person.canEdit, false);
  for (const number of DEMO_MEMBERS.map(({ phone }) => phone)) assert.ok(!JSON.stringify({ list, next, detail }).includes(number));
  assert.equal((await call(200, member, "GET", `${people}?q=${encodeURIComponent(DEMO_MEMBERS[0].phone)}`)).total, 0);
  await call(400, owner, "GET", `${people}?accountId=aarav`);
  await call(400, owner, "POST", people, { originCandidateId: "ISH-1001", name: "Fictional Person", candidateId: "ISH-1002" }, "invalid_identity_key");
});

test("multiple spouses and known parents retain explicit steps without inferring the other parent's identity", async (t) => {
  const { call, login, candidate, addPerson, addLink } = await setup(t);
  const owner = await login("aarav"), child = await candidate(owner);
  const father = await addPerson(owner, { name: "Fictional Father" });
  const mother = await addPerson(owner, { name: "Fictional Mother" });
  const otherSpouse = await addPerson(owner, { name: "Fictional Other Spouse" });
  await addLink(owner, child, father, "father", { parentKind: "biological" });
  await addLink(owner, child, mother, "mother", { parentKind: "adoptive" });
  await addLink(owner, father, mother, "spouse");
  await addLink(owner, father, otherSpouse, "spouse");
  const fatherDetails = await call(200, owner, "GET", `${people}/${father.id}`);
  assert.equal(fatherDetails.relationships.filter(({ relation }) => relation === "spouse").length, 2);
  assert.equal((await call(200, owner, "GET", `${people}/${otherSpouse.id}`)).relationships.length, 1);
  assert.equal((await call(200, owner, "GET", pathTo(child.id, otherSpouse.id))).status, "not_found");
  const path = await call(200, owner, "GET", pathTo(child.id, otherSpouse.id, { includeReported: true }));
  assert.equal(path.status, "found");
  assert.deepEqual(path.people.map(({ id }) => id), [child.id, father.id, otherSpouse.id]);
  assert.deepEqual(path.steps.map(({ relation }) => relation), ["father", "spouse"]);
  assert.ok(path.steps.every(({ status, kind }) => status === "reported" && kind === "family"));
  assert.equal(path.steps[0].parentKind, "biological");
  const reverse = await call(200, owner, "GET", pathTo(father.id, child.id, { includeReported: true }));
  assert.equal(reverse.steps[0].direction, "reverse");
  assert.equal(reverse.steps[0].relation, "father");
});

test("only candidate endpoints can confirm a report; dispute is terminal and grants stay independent", async (t) => {
  const { call, login, candidate, addLink, decide } = await setup(t);
  const owner = await login("aarav"), other = await login("ananya"), manager = await login("suresh");
  const a = await candidate(owner), b = await candidate(owner, "ISH-1002");
  const report = await addLink(manager, a, b, "sibling");
  assert.equal(report.status, "reported");
  assert.equal(report.permissions.confirm, false);
  assert.equal(report.contributor.name, "Suresh Jain");
  await decide(manager, report.id, "confirm", 403);
  assert.equal((await decide(owner, report.id, "confirm")).relationship.status, "reported");
  const confirmed = (await decide(other, report.id, "confirm")).relationship;
  assert.equal(confirmed.status, "confirmed");
  assert.equal(confirmed.confirmations.length, 2);
  assert.ok(JSON.stringify(confirmed.confirmations).includes(a.id));
  assert.ok(JSON.stringify(confirmed.confirmations).includes(b.id));
  assert.equal((await call(200, owner, "GET", pathTo(a.id, b.id))).status, "found");
  const before = await call(200, owner, "GET", "/api/grants");
  assert.equal((await decide(other, report.id, "dispute")).relationship.status, "disputed");
  await decide(owner, report.id, "confirm", [400, 409]);
  assert.equal((await call(200, owner, "GET", pathTo(a.id, b.id, { includeReported: true }))).status, "not_found");
  assert.deepEqual(await call(200, owner, "GET", "/api/grants"), before);
  assert.equal((await decide(manager, report.id, "withdraw")).relationship.status, "withdrawn");
  await decide(other, report.id, "confirm", [400, 409]);
  const history = await call(200, owner, "GET", `${people}/${a.id}`);
  assert.equal(history.relationships.find(({ id }) => id === report.id).status, "withdrawn");
});

test("unregistered relatives remain reported, extended assertions are never traversal shortcuts, social links are opt-in", async (t) => {
  const { call, login, candidate, addPerson, addLink, decide } = await setup(t);
  const owner = await login("aarav"), other = await login("ananya");
  const a = await candidate(owner), b = await candidate(owner, "ISH-1002");
  const relative = await addPerson(owner, { lifeStatus: "deceased" });
  const report = await addLink(owner, a, relative, "parent");
  await decide(owner, report.id, "confirm", [400, 403, 409]);
  const extended = await addLink(owner, a, b, "extended", { detail: "Mother's cousin's daughter" });
  assert.equal(extended.detail, "Mother's cousin's daughter");
  assert.equal((await call(200, owner, "GET", pathTo(a.id, b.id, { includeReported: true, includeSocial: true }))).status, "not_found");
  const social = await addLink(owner, a, b, "friend");
  await decide(owner, social.id, "confirm");
  await decide(other, social.id, "confirm");
  assert.equal((await call(200, owner, "GET", pathTo(a.id, b.id))).status, "not_found");
  const path = await call(200, owner, "GET", pathTo(a.id, b.id, { includeSocial: true }));
  assert.equal(path.status, "found");
  assert.equal(path.steps[0].kind, "social");
  assert.equal(path.steps[0].status, "confirmed");
});

test("cycles, self links, foreign workspaces and forged decision fields are rejected without graph mutations", async (t) => {
  const { call, login, candidate, addPerson, addLink } = await setup(t);
  const owner = await login("aarav"), other = await login("ananya");
  const a = await candidate(owner), b = await addPerson(owner), c = await addPerson(owner, { name: "Fictional Grandparent" });
  await addLink(owner, a, b, "mother");
  await addLink(owner, b, c, "father");
  const body = { originCandidateId: "ISH-1001", fromPersonId: c.id, toPersonId: a.id, relation: "parent" };
  await call([400, 409], owner, "POST", links, body, "invalid_ancestry_cycle");
  await call([400, 409], owner, "POST", links, { ...body, fromPersonId: a.id }, "invalid_self_relation");
  await call(403, other, "POST", links, body, "foreign_workspace_write");
  await call(400, owner, "POST", links, { ...body, status: "confirmed" }, "forged_confirmed_link");
  const detail = await call(200, owner, "GET", `${people}/${c.id}`);
  assert.equal(detail.relationships.length, 1);
  await call(400, owner, "POST", `${links}/${detail.relationships[0].id}/decision`, { action: "confirm", actorId: "ananya" });
  await call(400, owner, "GET", pathTo(a.id, c.id, { includeReported: "yes" }));
  await call(403, owner, "PATCH", `${people}/${a.id}`, { name: "Forged Candidate Name" });
});

test("reader/restricted/full access, pausing, withdrawal and revocation follow current visibility", async (t) => {
  const { call, login, candidate, addPerson, addLink } = await setup(t);
  const owner = await login("aarav"), reader = await login("rekha"), manager = await login("suresh"), outsider = await login("ananya");
  const a = await candidate(owner), b = await addPerson(manager);
  await addLink(manager, a, b, "father");
  await call(403, reader, "POST", people, { originCandidateId: "ISH-1001", name: "Fictional Reader Entry", city: "Pune", lifeStatus: "unknown" }, "reader_person_denied");
  await call(200, owner, "POST", "/api/grants/g1/decision", { status: "approved", level: "restricted" });
  await call(403, manager, "PATCH", `${people}/${b.id}`, { name: "Fictional Restricted Edit" });
  await call(200, manager, "GET", `${people}/${b.id}`);
  await call(200, owner, "PATCH", "/api/profiles/ISH-1001", { status: "paused" });
  await call(404, outsider, "GET", `${people}/${a.id}`);
  await call(404, outsider, "GET", `${people}/${b.id}`);
  assert.equal((await call(200, outsider, "GET", `${people}?q=${encodeURIComponent(b.name)}`)).items.some(({ id }) => id === b.id), false);
  await call(404, outsider, "GET", pathTo(a.id, b.id, { includeReported: true }));
  await call(200, reader, "GET", `${people}/${b.id}`);
  await call(200, owner, "POST", "/api/grants/g2/decision", { status: "revoked", level: "reader" });
  await call(403, reader, "GET", `${people}/${b.id}`);
  await call(200, owner, "PATCH", `${people}/${b.id}`, { action: "withdraw" });
  await call(404, owner, "GET", `${people}/${b.id}`);
  assert.equal((await call(200, owner, "GET", `${people}/${a.id}`)).relationships.length, 0);
  await call(200, owner, "PATCH", "/api/profiles/ISH-1001", { status: "active" });
  await call(404, outsider, "GET", `${people}/${b.id}`);
});

test("stable request IDs survive retries, edits, restarts and migration from schema three", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "ishaan-family-test-")), dbPath = join(folder, "fictional.sqlite");
  let current;
  try {
    current = await setup(t, { dbPath });
    const owner = await current.login("aarav");
    await current.call(200, owner, "POST", "/api/saved/ISH-1002", { saved: true });
    const media = await current.call(201, owner, "POST", "/api/profiles/ISH-1001/media", { kind: "photo", data: fictionalPhoto().toString("base64") });
    // Exercise the released schema-three shape, not an artificially downgraded version number alone.
    current.api.store.db.exec("DROP TABLE biodata_publications; DROP TABLE biodata_documents; DROP TABLE support_requests; DROP TABLE matchmaker_role_audit; DROP TABLE matchmaker_grants; DROP TABLE catalogue_decisions; DROP TABLE catalogue_submissions; DROP TABLE catalogue_reviewer_audit; DROP TABLE catalogue_reviewers; DROP TABLE parivaar_labels; DROP TABLE parivaar_entries; DROP TABLE ping_replies; DROP TABLE reply_threads; DROP TABLE notification_reads; DROP TABLE family_history; DROP TABLE family_confirmations; DROP TABLE family_relationships; DROP TABLE family_people; PRAGMA user_version=3;");
    await current.close();
    current = await setup(t, { dbPath, seed: false });
    assert.equal(current.api.store.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
    assert.equal((await current.call(200, owner, "GET", "/api/saved")).items[0].id, "ISH-1002");
    assert.deepEqual(await current.call(200, owner, "GET", "/api/profiles/ISH-1001/media"), media);
    const a = await current.candidate(owner), input = { name: "Fictional Stable Relative" };
    const b = await current.addPerson(owner, input, "durable_family_person");
    assert.equal((await current.addPerson(owner, input, "durable_family_person")).id, b.id);
    const report = await current.addLink(owner, a, b, "parent", {}, "durable_family_link");
    assert.equal((await current.addLink(owner, a, b, "parent", {}, "durable_family_link")).id, report.id);
    await current.call(409, owner, "POST", people, { originCandidateId: "ISH-1001", name: "Different Name", city: "Pune", lifeStatus: "unknown" }, "durable_family_person");
    await current.call(200, owner, "PATCH", `${people}/${b.id}`, { city: "Indore" });
    await current.close();
    current = await setup(t, { dbPath, seed: false });
    assert.equal((await current.candidate(owner)).id, a.id);
    assert.equal((await current.call(200, owner, "GET", `${people}/${b.id}`)).person.city, "Indore");
    assert.equal((await current.addLink(owner, a, b, "parent", {}, "durable_family_link")).id, report.id);
    await current.call(200, owner, "PATCH", "/api/profiles/ISH-1001", { name: "Fictional Updated Candidate", city: "Bhopal" });
    const fresh = (await current.call(200, owner, "GET", `${people}/${a.id}`)).person;
    assert.equal(fresh.name, "Fictional Updated Candidate");
    assert.equal(fresh.city, "Bhopal");
  } finally {
    await current?.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

test("a family write rechecks a revoked manager after receiving a delayed request body", async (t) => {
  const { api, base, call, login } = await setup(t);
  const owner = await login("aarav"), manager = await login("suresh");
  const body = JSON.stringify({ originCandidateId: "ISH-1001", name: "Fictional Delayed Relative", city: "Pune", lifeStatus: "unknown" });
  const accepted = new Promise((resolve) => api.server.prependOnceListener("request", resolve));
  let incoming;
  const response = new Promise((resolve, reject) => {
    incoming = requestHttp(base + people, { method: "POST", headers: {
      Authorization: `Bearer ${manager}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "Idempotency-Key": "delayed_family_create",
    } }, (result) => { result.resume(); result.on("end", () => resolve(result.statusCode)); });
    incoming.on("error", reject);
    incoming.write(body.slice(0, -1));
  });
  try {
    await accepted;
    await call(200, owner, "POST", "/api/grants/g1/decision", { status: "revoked", level: "full" });
    incoming.end(body.at(-1));
    assert.equal(await response, 403);
    assert.equal((await call(200, owner, "GET", `${people}?q=Fictional%20Delayed%20Relative`)).total, 0);
  } finally { incoming.destroy(); await response.catch(() => {}); }
});

test("a long recorded lineage returns a bounded result and never invents a shorter path", async (t) => {
  const { call, login, candidate, addPerson, addLink } = await setup(t);
  const owner = await login("aarav"), start = await candidate(owner), relatives = [start];
  for (let i = 1; i <= 9; i++) {
    const next = await addPerson(owner, { name: `Fictional Generation ${i}`, lifeStatus: "unknown" });
    await addLink(owner, relatives.at(-1), next, "parent", { parentKind: "unknown" });
    relatives.push(next);
  }
  const exact = await call(200, owner, "GET", pathTo(start.id, relatives[8].id, { includeReported: true }));
  assert.equal(exact.status, "found");
  assert.equal(exact.steps.length, 8);
  assert.deepEqual(exact.people.map(({ id }) => id), relatives.slice(0, 9).map(({ id }) => id));
  const beyond = await call(200, owner, "GET", pathTo(start.id, relatives[9].id, { includeReported: true }));
  assert.equal(beyond.status, "limit");
  assert.deepEqual(beyond.people, []);
  assert.deepEqual(beyond.steps, []);
  assert.equal(beyond.limits.maxSteps, 8);
  assert.equal(beyond.limits.maxVisitedPeople, 200);
  assert.equal(beyond.limits.maxExaminedLinks, 1000);
  assert.ok(beyond.limits.visitedPeople <= 200);
  assert.ok(beyond.limits.examinedLinks <= 1000);
});

test("retry projections respect current endpoint visibility and manager permissions", async (t) => {
  const { call, login, candidate, addPerson, addLink } = await setup(t);
  const owner = await login("aarav"), manager = await login("suresh"), other = await login("ananya");
  const a = await candidate(owner), b = await candidate(owner, "ISH-1002");
  const report = await addLink(manager, a, b, "sibling", {}, "permission_retry_link");
  const body = { originCandidateId: "ISH-1001", fromPersonId: a.id, toPersonId: b.id, relation: "sibling" };
  await call(200, other, "PATCH", "/api/profiles/ISH-1002", { status: "paused" });
  await call(404, manager, "POST", links, body, "permission_retry_link");
  const detail = await call(200, owner, "GET", `${people}/${a.id}`);
  assert.equal(detail.relationships.some(({ id }) => id === report.id), false);
  const suggestions = await call(200, owner, "GET", `${people}?candidateId=ISH-1001`);
  assert.ok(!JSON.stringify(suggestions).includes(b.id));
  await call(200, other, "PATCH", "/api/profiles/ISH-1002", { status: "active" });
  assert.equal((await addLink(manager, a, b, "sibling", {}, "permission_retry_link")).id, report.id);
  const relative = await addPerson(manager, { name: "Fictional Retry Relative" }, "permission_retry_person");
  await call(200, owner, "POST", "/api/grants/g1/decision", { status: "revoked", level: "full" });
  await call(403, manager, "POST", links, body, "permission_retry_link");
  await call(403, manager, "POST", people, { originCandidateId: "ISH-1001", name: "Fictional Retry Relative", city: "Pune", lifeStatus: "unknown" }, "permission_retry_person");
  assert.equal((await call(200, owner, "GET", `${people}/${relative.id}`)).person.id, relative.id);
});
