import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "../src/api-client.mjs";
import { createConnectedSession, profilePayload } from "../src/connected-session.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const entry = { id: "parivaar-example", name: "Example", nameHi: "उदाहरण", context: "Fictional catalogue entry", aliases: ["Example family"] };
const submission = { id: "request-example", name: "Example", status: "pending", note: "Private fictional review note" };

function setup() {
  let serial = 0, current = { account: { id: "reviewer" }, membership: "setup", represented: [], grants: [], catalogueReviewer: true };
  const waiting = new Map(), calls = [];
  const client = createApiClient({ baseUrl: "http://localhost:8787", fetchImpl: async (url, options) => {
    const parsed = new URL(url), path = parsed.pathname, key = `${options.method} ${path}`;
    calls.push({ url: parsed, options });
    if (waiting.has(key)) {
      const hold = waiting.get(key); waiting.delete(key);
      hold.arrived.resolve({ url: parsed, options });
      return hold.result.promise;
    }
    if (path === "/api/health") return json({ mode: "local-development", authentication: "development-otp-no-sms" });
    if (path === "/api/dev/otp/request") return json({ challengeId: "fixture", devCode: "123456" });
    if (path === "/api/dev/otp/verify") return json({ token: "a".repeat(64), account: current.account });
    if (path === "/api/auth/logout") return json({ ok: true });
    if (path === "/api/me") return json(current);
    if (path === "/api/catalogue/parivaars") return json({ items: [entry] });
    if (["/api/profiles", "/api/saved", "/api/pings"].includes(path)) return json({ items: [], total: 0 });
    throw new Error(`Unexpected ${key}`);
  } });
  const session = createConnectedSession({ client, requestId: () => `catalogue-request-${++serial}` });
  const hold = (method, path) => {
    const value = { arrived: deferred(), result: deferred() };
    waiting.set(`${method} ${path}`, value); return value;
  };
  const login = async () => {
    assert.ok(await session.requestOtp("+19995550801"));
    assert.ok(await session.verifyOtp("123456", "Fictional Reviewer"));
    assert.equal(session.getSnapshot().error, null);
  };
  return { session, client, hold, login, calls, changeMe: (next) => { current = { ...current, ...next }; } };
}

test("catalogue is available during candidate setup; reviewer authority comes only from me", async () => {
  const { session, login, changeMe } = setup();
  assert.equal(session.getSnapshot().catalogueReviewer, false);
  await login();
  assert.equal(session.getSnapshot().membership, "setup");
  assert.equal(session.getSnapshot().catalogueReviewer, true);
  assert.deepEqual(session.getSnapshot().parivaars, [entry]);
  changeMe({ catalogueReviewer: "true" }); await session.refresh();
  assert.equal(session.getSnapshot().catalogueReviewer, false);
  await session.logout();
  assert.equal(session.getSnapshot().catalogueReviewer, false);
  assert.deepEqual(session.getSnapshot().parivaars, []);
});

test("catalogue API encodes queries and decision IDs with authenticated no-store requests", async () => {
  const { session, hold, login } = setup(); await login();
  for (const [path, action, query] of [
    ["/api/catalogue/submissions", () => session.listCatalogueSubmissions({ limit: 20, offset: 40 }), { limit: "20", offset: "40" }],
    ["/api/catalogue/review", () => session.listCatalogueReview({ status: "pending", limit: 20, offset: 0 }), { status: "pending", limit: "20", offset: "0" }],
  ]) {
    const next = hold("GET", path), task = action(), sent = await next.arrived.promise;
    assert.deepEqual(Object.fromEntries(sent.url.searchParams), query);
    assert.ok(sent.options.headers.Authorization);
    assert.equal(sent.options.credentials, "omit"); assert.equal(sent.options.cache, "no-store");
    next.result.resolve(json({ items: [submission], total: 1, limit: 20, offset: 0 }));
    assert.equal((await task).items[0].id, submission.id);
  }
  const next = hold("POST", "/api/catalogue/submissions/request%2Fexample%3F/decision");
  const body = { action: "alias", entryId: entry.id, note: "Reviewed fictional spelling" };
  const task = session.decideCatalogue("request/example?", body), sent = await next.arrived.promise;
  assert.deepEqual(JSON.parse(sent.options.body), body); assert.ok(sent.options.headers["Idempotency-Key"]);
  next.result.resolve(json({ submission: { ...submission, status: "approved" } })); await task;
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(submission.note));
});

test("uncertain catalogue writes reuse keys; confirmed writes survive follow-up refresh failure", async () => {
  const { session, hold, login } = setup(); await login();
  for (const [path, action] of [
    ["/api/catalogue/submissions", () => session.submitCatalogue({ name: "Example", note: submission.note })],
    ["/api/catalogue/submissions/request-example/decision", () => session.decideCatalogue(submission.id, { action: "reject", note: "Fictional duplicate" })],
  ]) {
    const first = hold("POST", path), failed = assert.rejects(action());
    const sent = await first.arrived.promise;
    first.result.reject(new TypeError("Network interrupted")); await failed;
    const second = hold("POST", path), retried = action(), resent = await second.arrived.promise;
    assert.equal(resent.options.headers["Idempotency-Key"], sent.options.headers["Idempotency-Key"]);
    second.result.resolve(json({ submission })); assert.deepEqual(await retried, { submission });
    const refresh = hold("GET", "/api/catalogue/parivaars"), refreshing = assert.rejects(session.refreshCatalogue());
    await refresh.arrived.promise; refresh.result.reject(new TypeError("Refresh interrupted")); await refreshing;
    const third = hold("POST", path), fresh = action(), thirdSent = await third.arrived.promise;
    assert.notEqual(thirdSent.options.headers["Idempotency-Key"], sent.options.headers["Idempotency-Key"]);
    third.result.resolve(json({ submission })); await fresh;
  }
});

test("reviewer revocation clears scope and private review responses cannot survive it", async () => {
  const { session, hold, login, changeMe } = setup(); await login();
  const oldScope = session.getSnapshot().mediaScope;
  const pending = hold("GET", "/api/catalogue/review"), read = assert.rejects(session.listCatalogueReview(), { code: "authentication_superseded" });
  await pending.arrived.promise;
  const decision = hold("POST", "/api/catalogue/submissions/request-example/decision");
  const write = assert.rejects(session.decideCatalogue(submission.id, { action: "reject", note: "Reviewed" }), { status: 403 });
  await decision.arrived.promise; changeMe({ catalogueReviewer: false });
  decision.result.resolve(json({ error: "catalogue_reviewer_required" }, 403)); await write;
  assert.equal(session.getSnapshot().catalogueReviewer, false);
  assert.ok(session.getSnapshot().mediaScope > oldScope);
  pending.result.resolve(json({ items: [submission] })); await read;
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(submission.note));
});

test("late catalogue refresh and submission responses cannot enter a new account workspace", async () => {
  const { session, hold, login, changeMe } = setup(); await login();
  const pending = hold("GET", "/api/catalogue/parivaars"), oldRefresh = assert.rejects(session.refreshCatalogue(), { code: "authentication_superseded" });
  await pending.arrived.promise;
  const submit = hold("POST", "/api/catalogue/submissions"), oldWrite = assert.rejects(session.submitCatalogue({ name: "Private example" }), { code: "authentication_superseded" });
  await submit.arrived.promise;
  await session.logout(); changeMe({ account: { id: "next-member" }, catalogueReviewer: false }); await login();
  pending.result.resolve(json({ items: [{ ...entry, name: "Old workspace result" }] }));
  submit.result.resolve(json({ submission })); await Promise.all([oldRefresh, oldWrite]);
  assert.equal(session.getSnapshot().account.id, "next-member");
  assert.deepEqual(session.getSnapshot().parivaars, [entry]);
  assert.equal(session.getSnapshot().catalogueReviewer, false);
});

test("explicit catalogue family IDs survive profile payload while reviewer fields are excluded", () => {
  const familyIds = { dada: entry.id, dadi: null, nana: null, nani: null };
  const payload = profilePayload({ family: entry.name, branches: { dada: entry.name }, familyIds, catalogueReviewer: true, reviewerId: "forged" });
  assert.deepEqual(payload.familyIds, familyIds);
  assert.ok(!Object.hasOwn(payload, "catalogueReviewer")); assert.ok(!Object.hasOwn(payload, "reviewerId"));
});
