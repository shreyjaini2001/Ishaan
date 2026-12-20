import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "../src/api-client.mjs";
import { createConnectedSession } from "../src/connected-session.mjs";

const token = "a".repeat(64);
const profile = { id: "ISH-fictional", name: "Fictional Candidate", status: "paused" };
const account = { id: "fictional-candidate", candidateId: profile.id };
const actor = { id: "fictional-manager", candidateId: null };
const membership = (owner = account, level = "candidate") => ({ account: owner, membership: "member", represented: [{ profile, level, permissions: { edit: true } }], grants: [] });
const input = { originCandidateId: profile.id, name: "Fictional Relative", city: "Pune", lifeStatus: "unknown" };
const link = { originCandidateId: profile.id, fromPersonId: "fictional-a", toPersonId: "fictional-b", relation: "parent" };
const person = { id: "fictional-private-person", ...input, candidateId: null, canEdit: true, canWithdraw: true };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function setup(initial = membership()) {
  let me = initial, key = 0;
  const pending = new Map(), requests = [];
  const client = createApiClient({ baseUrl: "http://127.0.0.1:8787", fetchImpl: async (url, options) => {
    const parsed = new URL(url), path = parsed.pathname, id = `${options.method} ${path}`;
    requests.push({ path, url, options });
    if (pending.has(id)) {
      const queued = pending.get(id); pending.delete(id);
      assert.equal(options.headers.Authorization, `Bearer ${token}`);
      assert.equal(options.credentials, "omit");
      assert.equal(options.cache, "no-store");
      assert.ok(!url.includes(token));
      queued.arrived.resolve({ url: parsed, options });
      return queued.result.promise;
    }
    if (path === "/api/health") return json({ mode: "local-development", authentication: "development-otp-no-sms" });
    if (path === "/api/dev/otp/request") return json({ challengeId: "fictional", devCode: "123456" });
    if (path === "/api/dev/otp/verify") return json({ token, account: me.account });
    if (path === "/api/auth/logout") return json({ ok: true });
    if (path === "/api/me") return json(me);
    if (["/api/profiles", "/api/saved", "/api/pings", "/api/catalogue/parivaars"].includes(path)) return json({ items: [], total: 0 });
    throw new Error(`Unexpected ${id}`);
  } });
  const session = createConnectedSession({ client, requestId: () => `family_retry_key_${++key}` });
  const hold = (method, path) => {
    const queued = { arrived: deferred(), result: deferred() };
    pending.set(`${method} ${path}`, queued);
    return queued;
  };
  const signIn = async () => {
    assert.ok(await session.requestOtp("+19995550791"));
    assert.ok(await session.verifyOtp("123456", "Fictional Tester"));
  };
  return { client, session, hold, signIn, requests, changeMe: (value) => { me = value; } };
}

test("family API methods preserve explicit direction, query options and authenticated request bodies", async () => {
  const { session, hold, signIn } = setup();
  await signIn();
  const checks = [
    ["GET", "/api/family/people", () => session.listFamilyPeople({ q: "Fictional & Same", candidateId: profile.id, limit: 5, offset: 2 }), { items: [], total: 0 }, null, { q: "Fictional & Same", candidateId: profile.id, limit: "5", offset: "2" }],
    ["GET", "/api/family/people/fictional-private-person", () => session.getFamilyPerson(person.id, { limit: 5, offset: 2 }), { person, relationships: [] }, null, { limit: "5", offset: "2" }],
    ["PATCH", "/api/family/people/fictional-private-person", () => session.updateFamilyPerson(person.id, { city: "Indore" }), { person: { ...person, city: "Indore" } }, { city: "Indore" }],
    ["POST", "/api/family/relationships/fictional-link/decision", () => session.decideFamilyRelationship("fictional-link", "dispute"), { relationship: { id: "fictional-link", status: "disputed" } }, { action: "dispute" }],
    ["GET", "/api/family/path", () => session.findFamilyPath({ from: "fictional-a", to: "fictional-b", includeReported: false, includeSocial: true }), { status: "not_found", people: [], steps: [] }, null, { from: "fictional-a", to: "fictional-b", includeReported: "false", includeSocial: "true" }],
  ];
  for (const [method, path, action, result, body, query] of checks) {
    const queued = hold(method, path), task = action(), sent = await queued.arrived.promise;
    if (body) assert.deepEqual(JSON.parse(sent.options.body), body);
    if (query) assert.deepEqual(Object.fromEntries(sent.url.searchParams), query);
    queued.result.resolve(json(result));
    assert.deepEqual(await task, result);
  }
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(person.id), "Family results belong to the scoped view, not an account-independent cache");
});

test("family creation reuses uncertain-delivery keys but gives separate successful actions separate identities", async () => {
  const { session, hold, signIn } = setup();
  await signIn();
  for (const [path, create, result] of [
    ["/api/family/people", () => session.createFamilyPerson(input), { person }],
    ["/api/family/relationships", () => session.createFamilyRelationship(link), { relationship: { id: "fictional-link", status: "reported" } }],
  ]) {
    const first = hold("POST", path), uncertain = assert.rejects(create());
    const firstSent = await first.arrived.promise;
    const key = firstSent.options.headers["Idempotency-Key"];
    assert.ok(key);
    first.result.reject(new TypeError("Fictional connection interrupted"));
    await uncertain;
    const retry = hold("POST", path), retried = create();
    assert.equal((await retry.arrived.promise).options.headers["Idempotency-Key"], key);
    retry.result.resolve(json(result, 201));
    assert.deepEqual(await retried, result);
    const later = hold("POST", path), created = create();
    assert.notEqual((await later.arrived.promise).options.headers["Idempotency-Key"], key);
    later.result.resolve(json(result, 201));
    await created;
  }
});

test("family field validation failures release the retry key without altering account authority", async () => {
  const { session, hold, signIn } = setup();
  await signIn();
  const first = hold("POST", "/api/family/people"), task = assert.rejects(session.createFamilyPerson(input), { code: "validation" });
  const key = (await first.arrived.promise).options.headers["Idempotency-Key"];
  first.result.resolve(json({ error: { code: "validation", fields: ["name"] } }, 400));
  await task;
  const retry = hold("POST", "/api/family/people"), retried = session.createFamilyPerson(input);
  assert.notEqual((await retry.arrived.promise).options.headers["Idempotency-Key"], key);
  retry.result.resolve(json({ person }, 201));
  await retried;
  assert.equal(session.getSnapshot().account.id, account.id);
});

test("late family reads, paths and writes cannot enter another account on a shared device", async () => {
  const { session, hold, signIn, changeMe } = setup();
  await signIn();
  const reading = hold("GET", `/api/family/people/${person.id}`), path = hold("GET", "/api/family/path"), creating = hold("POST", "/api/family/people");
  const rejected = [
    assert.rejects(session.getFamilyPerson(person.id), { code: "authentication_superseded" }),
    assert.rejects(session.findFamilyPath({ from: "fictional-a", to: "fictional-b" }), { code: "authentication_superseded" }),
    assert.rejects(session.createFamilyPerson(input), { code: "authentication_superseded" }),
  ];
  await Promise.all([reading.arrived.promise, path.arrived.promise, creating.arrived.promise]);
  changeMe({ account: { id: "fictional-new-member", candidateId: null }, membership: "setup", represented: [], grants: [] });
  await signIn();
  reading.result.resolve(json({ person, relationships: [] }));
  path.result.resolve(json({ status: "found", people: [person], steps: [] }));
  creating.result.resolve(json({ person }, 201));
  await Promise.all(rejected);
  assert.equal(session.getSnapshot().account.id, "fictional-new-member");
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(person.name));
});

test("a learned family access denial invalidates an older pending path and dashboard", async () => {
  const { session, hold, signIn, changeMe } = setup(membership(actor, "full"));
  await signIn();
  const dashboard = hold("GET", "/api/profiles"), refreshing = session.refresh();
  await dashboard.arrived.promise;
  const path = hold("GET", "/api/family/path"), finding = assert.rejects(session.findFamilyPath({ from: "fictional-a", to: "fictional-b" }), { code: "authentication_superseded" });
  await path.arrived.promise;
  changeMe({ account: actor, membership: "setup", represented: [], grants: [] });
  const denied = hold("GET", `/api/family/people/${person.id}`), reading = assert.rejects(session.getFamilyPerson(person.id), { code: "candidate_or_approved_link_required" });
  await denied.arrived.promise;
  denied.result.resolve(json({ error: { code: "candidate_or_approved_link_required" } }, 403));
  await reading;
  path.result.resolve(json({ status: "found", people: [person], steps: [] }));
  dashboard.result.resolve(json({ items: [profile], total: 1 }));
  await Promise.all([finding, refreshing]);
  assert.equal(session.getSnapshot().membership, "setup");
  assert.deepEqual(session.getSnapshot().represented, []);
  assert.deepEqual(session.getSnapshot().profiles, []);
});

test("family expiry clears the same login even after a refresh advances the authority scope", async () => {
  const { session, hold, signIn } = setup();
  await signIn();
  const path = hold("GET", "/api/family/path"), reading = assert.rejects(session.findFamilyPath({ from: "fictional-a", to: "fictional-b" }), { code: "authentication_required" });
  await path.arrived.promise;
  assert.ok(await session.refresh());
  path.result.resolve(json({ error: { code: "authentication_required" } }, 401));
  await reading;
  assert.equal(session.getSnapshot().phase, "signedOut");
  assert.equal(session.getSnapshot().account, null);
  assert.deepEqual(session.getSnapshot().represented, []);
});
