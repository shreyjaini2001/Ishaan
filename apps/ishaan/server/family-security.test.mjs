import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { randomUUID } from "node:crypto";
import { createIshaanServer } from "./http.mjs";

const people = "/api/family/people", relationships = "/api/family/relationships";
const phones = { owner: "+19995550101", other: "+19995550102", third: "+19995550103", manager: "+19995550108", reader: "+19995550109" };

async function fixture(t, options = {}) {
  const api = createIshaanServer({ allowDevAuth: true, seed: true, ...options });
  const base = await api.listen(0);
  t.after(() => api.close());
  let sequence = 0;
  async function call(status, token, method, path, body, key) {
    const response = await fetch(base + path, { method, headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(key ? { "Idempotency-Key": key } : {}),
    }, body: body === undefined ? undefined : JSON.stringify(body) });
    const result = await response.json();
    assert.ok((Array.isArray(status) ? status : [status]).includes(response.status), `${method} ${path} returned ${response.status}: ${JSON.stringify(result.error ?? {})}`);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return result;
  }
  async function login(role) {
    const challenge = await call(200, null, "POST", "/api/dev/otp/request", { phone: phones[role] ?? role });
    return (await call(200, null, "POST", "/api/dev/otp/verify", { challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional Security Reviewer" })).token;
  }
  const candidate = async (token, id = "ISH-1001") => (await call(200, token, "GET", `${people}?candidateId=${id}`)).items.find(p => p.candidateId === id);
  const addPerson = async (token, fields = {}) => (await call(201, token, "POST", people, { originCandidateId: "ISH-1001", name: "Fictional Security Relative", city: "Pune", lifeStatus: "unknown", ...fields }, `security_person_${++sequence}`)).person;
  const addRelationship = async (token, from, to, fields = {}) => (await call(201, token, "POST", relationships, { originCandidateId: "ISH-1001", fromPersonId: from.id, toPersonId: to.id, relation: "sibling", ...fields }, `security_relation_${++sequence}`)).relationship;
  const decide = (status, token, id, action) => call(status, token, "POST", `${relationships}/${id}/decision`, { action });
  const path = (token, from, to, status = 200) => call(status, token, "GET", `/api/family/path?from=${from.id}&to=${to.id}&includeReported=true&includeSocial=true`);
  return { api, base, call, login, candidate, addPerson, addRelationship, decide, path };
}

test("family rejects authority and identity overrides without partial records or audit entries", async t => {
  const f = await fixture(t), token = await f.login("owner"), self = await f.candidate(token);
  const other = await f.candidate(token, "ISH-1002");
  const counts = () => ["family_people", "family_relationships", "family_history", "family_confirmations"].map(table => f.api.store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n);
  const before = counts();
  const person = { originCandidateId: "ISH-1001", name: "Fictional New Person", city: "Pune", lifeStatus: "unknown" };
  const link = { originCandidateId: "ISH-1001", fromPersonId: self.id, toPersonId: other.id, relation: "sibling" };
  for (const field of ["id", "candidateId", "accountId", "contributorId", "canEdit", "canWithdraw", "withdrawn"]) {
    await f.call(400, token, "POST", people, { ...person, [field]: field === "canEdit" ? true : "forged" }, `forged_person_${field}`);
  }
  for (const field of ["id", "status", "actorId", "contributor", "confirmations", "permissions"]) {
    await f.call(400, token, "POST", relationships, { ...link, [field]: field === "status" ? "confirmed" : "forged" }, `forged_relation_${field}`);
  }
  await f.call(400, token, "POST", people, { ...person, name: "Fictional\u202e Relative" }, "forged_bidi_person");
  await f.call(400, token, "POST", relationships, { ...link, parentKind: "biological" }, "invalid_sibling_kind");
  await f.call(400, token, "POST", relationships, { ...link, relation: "extended", detail: "" }, "missing_extended_detail");
  await f.call(400, token, "POST", relationships, { ...link, fromPersonId: { id: self.id } }, "invalid_endpoint_type");
  await f.call(400, token, "GET", `${people}?limit=1&limit=30`);
  await f.call(400, token, "GET", `/api/family/path?from=${self.id}&to=${other.id}&includeReported=false&includeReported=true`);
  await f.call(400, token, "POST", `${people}?actorId=other`, person, "query_actor_override");
  await f.call(403, token, "PATCH", `${people}/${self.id}`, { lifeStatus: "deceased" });
  await f.call(403, token, "PATCH", `${people}/${self.id}`, { action: "withdraw" });
  assert.deepEqual(counts(), before);
  assert.equal((await f.call(200, token, "GET", `${people}/${self.id}`)).person.lifeStatus, "living");
});

test("full access does not grant another contributor's withdrawal or candidate confirmation rights", async t => {
  const f = await fixture(t), owner = await f.login("owner"), manager = await f.login("manager"), reader = await f.login("reader"), other = await f.login("other");
  const self = await f.candidate(owner), target = await f.candidate(owner, "ISH-1002");
  const report = await f.addRelationship(manager, self, target);
  await f.call(200, owner, "POST", "/api/grants/g2/decision", { status: "approved", level: "full" });
  await f.decide(403, reader, report.id, "withdraw");
  await f.decide(403, reader, report.id, "confirm");
  await f.decide(403, manager, report.id, "confirm");
  await f.decide(403, manager, report.id, "dispute");
  await f.decide(403, other, report.id, "withdraw");
  await f.call(200, owner, "POST", "/api/grants/g1/decision", { status: "approved", level: "restricted" });
  await f.decide(403, manager, report.id, "withdraw");
  assert.equal((await f.decide(200, owner, report.id, "confirm")).relationship.status, "reported");
  assert.equal((await f.decide(200, owner, report.id, "confirm")).relationship.confirmations.length, 1);
  const confirmed = (await f.decide(200, other, report.id, "confirm")).relationship;
  assert.equal(confirmed.status, "confirmed");
  assert.deepEqual(new Set(confirmed.confirmations), new Set([self.id, target.id]));
  assert.equal((await f.decide(200, other, report.id, "dispute")).relationship.status, "disputed");
  await f.decide(409, owner, report.id, "confirm");
  assert.equal((await f.decide(200, owner, report.id, "withdraw")).relationship.status, "withdrawn");
  await f.decide(409, other, report.id, "dispute");
  assert.equal(f.api.store.db.prepare("SELECT status FROM grants WHERE id='g1'").get().status, "approved");
});

test("hidden intermediate candidates vanish from relationship totals, contexts and paths before pagination", async t => {
  const f = await fixture(t), owner = await f.login("owner"), third = await f.login("third"), reader = await f.login("reader");
  const a = await f.candidate(owner), b = await f.candidate(owner, "ISH-1002"), c = await f.candidate(owner, "ISH-1003");
  const first = await f.addRelationship(owner, a, c, { relation: "parent" });
  const second = await f.addRelationship(third, c, b, { originCandidateId: "ISH-1003", relation: "parent" });
  assert.equal((await f.path(reader, a, b)).status, "found");
  await f.call(200, third, "PATCH", "/api/profiles/ISH-1003", { status: "paused" });
  const detail = await f.call(200, reader, "GET", `${people}/${a.id}?limit=1`);
  assert.equal(detail.total, 0);
  assert.deepEqual(detail.relationships, []);
  const suggestions = await f.call(200, reader, "GET", `${people}?q=ISH-100&limit=30`);
  assert.ok(!suggestions.items.some(p => p.id === c.id));
  assert.equal(suggestions.total, suggestions.items.length);
  assert.ok(!JSON.stringify(suggestions).includes(c.id));
  assert.ok(!JSON.stringify(suggestions).includes(c.name));
  assert.equal((await f.path(reader, a, b)).status, "not_found");
  await f.path(reader, a, c, 404);
  await f.decide(404, reader, first.id, "confirm");
  await f.decide(404, reader, second.id, "confirm");
  await f.call(200, third, "PATCH", "/api/profiles/ISH-1003", { status: "active" });
  const relative = await f.addPerson(owner);
  await f.addRelationship(owner, a, relative);
  await f.call(200, owner, "PATCH", `${people}/${relative.id}`, { action: "withdraw" });
  const after = await f.call(200, reader, "GET", `${people}/${a.id}`);
  assert.equal(after.total, 1);
  assert.ok(!JSON.stringify(after).includes(relative.id));
  assert.ok(!JSON.stringify(await f.call(200, reader, "GET", people)).includes(relative.id));
  await f.path(reader, a, relative, 404);
});

test("logout and expiry during a family mutation body prevent writes and confirmation history", async t => {
  for (const mode of ["logout", "expiry"]) {
    await t.test(mode, async st => {
      let now = Date.now();
      const f = await fixture(st, { now: () => now }), owner = await f.login("owner");
      const a = await f.candidate(owner), b = await f.candidate(owner, "ISH-1002");
      const report = await f.addRelationship(owner, a, b);
      const body = JSON.stringify({ action: "confirm" });
      const started = new Promise(resolve => f.api.server.prependOnceListener("request", resolve));
      let outgoing;
      const result = new Promise((resolve, reject) => {
        outgoing = request(f.base + `${relationships}/${report.id}/decision`, { method: "POST", headers: {
          Authorization: `Bearer ${owner}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body),
        } }, response => { response.resume(); response.on("end", () => resolve(response.statusCode)); });
        outgoing.on("error", reject);
        outgoing.write(body.slice(0, -1));
      });
      try {
        await started;
        if (mode === "logout") await f.call(200, owner, "POST", "/api/auth/logout", {});
        else now += 25 * 60 * 60 * 1000;
        outgoing.end(body.at(-1));
        assert.equal(await result, 401);
        assert.equal(f.api.store.db.prepare("SELECT count(*) AS n FROM family_confirmations").get().n, 0);
        assert.equal(f.api.store.db.prepare("SELECT count(*) AS n FROM family_history WHERE action='confirm'").get().n, 0);
        assert.equal(f.api.store.db.prepare("SELECT status FROM family_relationships WHERE id=?").get(report.id).status, "reported");
      } finally { outgoing.destroy(); await result.catch(() => {}); }
    });
  }
});

test("setup-only and revoked representatives cannot use family read or write routes", async t => {
  const f = await fixture(t), owner = await f.login("owner"), manager = await f.login("manager"), setupOnly = await f.login("+19995550799");
  const a = await f.candidate(owner), b = await f.addPerson(owner), report = await f.addRelationship(owner, a, b);
  await f.call(200, owner, "POST", "/api/grants/g1/decision", { status: "revoked", level: "full" });
  for (const token of [manager, setupOnly]) {
    await f.call(403, token, "GET", people);
    await f.call(403, token, "GET", `${people}/${a.id}`);
    await f.path(token, a, b, 403);
    await f.call(403, token, "POST", people, { originCandidateId: "ISH-1001", name: "Fictional Unauthorized", city: "", lifeStatus: "unknown" }, "unauthorized_family_create");
    await f.call(403, token, "PATCH", `${people}/${b.id}`, { name: "Fictional Unauthorized" });
    await f.decide(403, token, report.id, "withdraw");
  }
  assert.equal((await f.call(200, owner, "GET", `${people}/${b.id}`)).person.name, b.name);
});

test("dense family graphs respect visited-person and examined-link caps without partial path disclosure", async t => {
  const f = await fixture(t), owner = await f.login("owner"), a = await f.candidate(owner), b = await f.candidate(owner, "ISH-1002");
  // Fixture setup bypasses per-account write throttling to exercise traversal at realistic graph density.
  f.api.store.transaction(() => {
    const add = f.api.store.db.prepare("INSERT INTO family_people(id,origin_candidate_id,name,city,life_status,contributor_id,created_at,updated_at) VALUES (?,'ISH-1001',?,'Pune','unknown','aarav',0,0)");
    const edge = f.api.store.db.prepare("INSERT INTO family_relationships(id,origin_candidate_id,from_person_id,to_person_id,relation,parent_kind,detail,status,contributor_id,duplicate_key,created_at) VALUES (?,'ISH-1001',?,?,?,'unknown','','reported','aarav',?,0)");
    for (let i = 0; i < 251; i++) {
      const id = randomUUID();
      add.run(id, `Fictional Dense Relative ${i}`);
      for (const relation of ["sibling", "spouse", "friend", "parent"]) edge.run(randomUUID(), a.id, id, relation, `${id}:${relation}`);
    }
  });
  const result = await f.path(owner, a, b);
  assert.equal(result.status, "limit");
  assert.deepEqual(result.people, []);
  assert.deepEqual(result.steps, []);
  assert.equal(result.limits.visitedPeople, 200);
  assert.equal(result.limits.examinedLinks, 1000);
});

test("a consistency rejection does not describe an ancestry cycle through hidden records", async t => {
  const f = await fixture(t), owner = await f.login("owner"), other = await f.login("other"), third = await f.login("third");
  const a = await f.candidate(owner), b = await f.candidate(owner, "ISH-1002"), c = await f.candidate(owner, "ISH-1003");
  await f.addRelationship(owner, a, c, { relation: "parent" });
  await f.addRelationship(third, c, b, { originCandidateId: "ISH-1003", relation: "parent" });
  await f.call(200, third, "PATCH", "/api/profiles/ISH-1003", { status: "paused" });
  assert.equal((await f.path(other, a, b)).status, "not_found");
  const body = { originCandidateId: "ISH-1002", fromPersonId: b.id, toPersonId: a.id, relation: "parent" };
  const hidden = await f.call(409, other, "POST", relationships, body, "hidden_consistency_probe");
  assert.notEqual(hidden.error.code, "family_cycle");
  assert.deepEqual(Object.keys(hidden.error), ["code"]);
  assert.ok(!JSON.stringify(hidden).includes(c.id));
  assert.ok(!JSON.stringify(hidden).includes(c.name));
  assert.equal(f.api.store.db.prepare("SELECT count(*) AS n FROM family_relationships").get().n, 2);
  await f.call(200, third, "PATCH", "/api/profiles/ISH-1003", { status: "active" });
  const visible = await f.call(400, other, "POST", relationships, body, "visible_consistency_probe");
  assert.equal(visible.error.code, "family_cycle");
});

test("known report withdrawal remains possible while endpoints are hidden without disclosing them", async t => {
  const f = await fixture(t), owner = await f.login("owner"), manager = await f.login("manager"), reader = await f.login("reader"), other = await f.login("other"), third = await f.login("third");
  const a = await f.candidate(owner), c = await f.candidate(owner, "ISH-1003");
  const contributorReport = await f.addRelationship(manager, a, c);
  const ownerReport = await f.addRelationship(manager, a, c, { relation: "friend" });
  await f.call(200, third, "PATCH", "/api/profiles/ISH-1003", { status: "paused" });
  // This member cannot see the report; the error must not reveal its existence.
  await f.decide(404, other, contributorReport.id, "withdraw");
  await f.decide(404, other, "fictional-missing-report", "withdraw");
  await f.call(200, owner, "POST", "/api/grants/g2/decision", { status: "approved", level: "full" });
  await f.decide(404, reader, contributorReport.id, "withdraw");
  await f.call(200, owner, "POST", "/api/grants/g1/decision", { status: "approved", level: "restricted" });
  await f.decide(404, manager, contributorReport.id, "withdraw");
  await f.call(200, owner, "POST", "/api/grants/g1/decision", { status: "approved", level: "full" });
  await f.decide(404, owner, contributorReport.id, "confirm");
  await f.decide(404, owner, contributorReport.id, "dispute");
  assert.deepEqual(await f.decide(200, manager, contributorReport.id, "withdraw"), { ok: true });
  assert.deepEqual(await f.decide(200, manager, contributorReport.id, "withdraw"), { ok: true });
  assert.deepEqual(await f.decide(200, owner, ownerReport.id, "withdraw"), { ok: true });
  assert.equal(f.api.store.db.prepare("SELECT count(*) AS n FROM family_history WHERE action='withdraw' AND entity_type='relationship'").get().n, 2);
  await f.call(200, owner, "POST", "/api/grants/g1/decision", { status: "revoked", level: "full" });
  await f.decide(403, manager, contributorReport.id, "withdraw");
  await f.call(200, third, "PATCH", "/api/profiles/ISH-1003", { status: "active" });
  const details = await f.call(200, owner, "GET", `${people}/${a.id}`);
  assert.equal(details.total, 2);
  assert.ok(details.relationships.every(r => r.status === "withdrawn"));
  assert.equal((await f.path(owner, a, c)).status, "not_found");
});
