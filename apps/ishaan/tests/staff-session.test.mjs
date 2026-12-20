import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "../src/api-client.mjs";
import { createConnectedSession, profilePayload } from "../src/connected-session.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const support = { id: "request-example", requester: { id: "member", name: "Fictional Member" }, matchmaker: { id: "staff", name: "Fictional Staff" }, body: "Private fictional support body", topic: "other", status: "open", resolution: "", createdAt: 1, resolvedAt: null };
function setup() {
  let current = { account: { id: "staff" }, membership: "setup", represented: [], grants: [], catalogueReviewer: false, staffRoles: ["matchmaker"] };
  const waiting = new Map();
  const client = createApiClient({ baseUrl: "http://localhost:8787", fetchImpl: async (url, options) => {
    const parsed = new URL(url), path = parsed.pathname, key = `${options.method} ${path}`;
    if (waiting.has(key)) { const hold = waiting.get(key); waiting.delete(key); hold.arrived.resolve({ url: parsed, options }); return hold.result.promise; }
    if (path === "/api/health") return json({ mode: "local-development", authentication: "development-otp-no-sms" });
    if (path === "/api/dev/otp/request") return json({ challengeId: "fixture", devCode: "123456" });
    if (path === "/api/dev/otp/verify") return json({ token: "a".repeat(64), account: current.account });
    if (path === "/api/auth/logout") return json({ ok: true });
    if (path === "/api/me") return json(current);
    if (["/api/catalogue/parivaars", "/api/profiles", "/api/saved", "/api/pings"].includes(path)) return json({ items: [], total: 0 });
    throw new Error(`Unexpected ${key}`);
  } });
  const session = createConnectedSession({ client });
  const hold = (method, path) => { const value = { arrived: deferred(), result: deferred() }; waiting.set(`${method} ${path}`, value); return value; };
  const login = async () => { assert.ok(await session.requestOtp("+19995550901")); assert.ok(await session.verifyOtp("123456", "Fictional Staff")); assert.equal(session.getSnapshot().error, null); };
  return { session, client, hold, login, changeMe: next => { current = { ...current, ...next }; } };
}

test("staff roles come from recognized server authority and never create candidate membership", async () => {
  const { session, login, changeMe } = setup();
  assert.deepEqual(session.getSnapshot().staffRoles, []);
  await login(); assert.deepEqual(session.getSnapshot().staffRoles, ["matchmaker"]); assert.equal(session.getSnapshot().membership, "setup");
  changeMe({ staffRoles: ["administrator", "catalogue_reviewer"], catalogueReviewer: false }); await session.refresh();
  assert.deepEqual(session.getSnapshot().staffRoles, []);
  changeMe({ staffRoles: "matchmaker", catalogueReviewer: true }); await session.refresh();
  assert.deepEqual(session.getSnapshot().staffRoles, ["catalogue_reviewer"]);
  const payload = profilePayload({ name: "Example", staffRoles: ["matchmaker"], matchmaker: true });
  assert.ok(!Object.hasOwn(payload, "staffRoles")); assert.ok(!Object.hasOwn(payload, "matchmaker"));
  await session.logout(); assert.deepEqual(session.getSnapshot().staffRoles, []);
});

test("support APIs encode request IDs, retain delivery keys and never store private support in the shared snapshot", async () => {
  const { session, hold, login } = setup(); await login();
  for (const [path, action, params] of [
    ["/api/support/matchmakers", () => session.listMatchmakers(), {}],
    ["/api/support/requests", () => session.listSupportRequests({ limit: 20, offset: 40 }), { limit: "20", offset: "40" }],
    ["/api/staff/requests", () => session.listStaffRequests({ limit: 20, offset: 0 }), { limit: "20", offset: "0" }],
  ]) {
    const next = hold("GET", path), reading = action(), sent = await next.arrived.promise;
    assert.deepEqual(Object.fromEntries(sent.url.searchParams), params); assert.ok(sent.options.headers.Authorization);
    assert.equal(sent.options.credentials, "omit"); assert.equal(sent.options.cache, "no-store");
    next.result.resolve(json({ items: [support], total: 1 })); assert.equal((await reading).items[0].id, support.id);
  }
  const input = { matchmakerId: "staff", topic: "other", body: support.body };
  const created = hold("POST", "/api/support/requests"), posting = session.createSupportRequest(input, "explicit_support_delivery"), sent = await created.arrived.promise;
  assert.deepEqual(JSON.parse(sent.options.body), input); assert.equal(sent.options.headers["Idempotency-Key"], "explicit_support_delivery");
  created.result.resolve(json({ request: support })); await posting;
  const resolved = hold("POST", "/api/staff/requests/request%2Fexample%3F/resolve"), resolving = session.resolveSupportRequest("request/example?", { note: "Resolved" }, "explicit_resolution_delivery"), decision = await resolved.arrived.promise;
  assert.deepEqual(JSON.parse(decision.options.body), { note: "Resolved" }); assert.equal(decision.options.headers["Idempotency-Key"], "explicit_resolution_delivery");
  resolved.result.resolve(json({ request: support })); await resolving;
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(support.body));
});

test("staff revocation clears scope and rejects old private queue responses", async () => {
  const { session, hold, login, changeMe } = setup(); await login(); const scope = session.getSnapshot().mediaScope;
  const queued = hold("GET", "/api/staff/requests"), reading = assert.rejects(session.listStaffRequests(), { code: "authentication_superseded" }); await queued.arrived.promise;
  const resolution = hold("POST", "/api/staff/requests/request-example/resolve"), resolving = assert.rejects(session.resolveSupportRequest(support.id, { note: "Private resolution" }, "revoked_staff_delivery"), { status: 403 });
  await resolution.arrived.promise; changeMe({ staffRoles: [] }); resolution.result.resolve(json({ error: { code: "permission" } }, 403)); await resolving;
  assert.deepEqual(session.getSnapshot().staffRoles, []); assert.ok(session.getSnapshot().mediaScope > scope);
  queued.result.resolve(json({ items: [support] })); await reading;
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(support.body));
});

test("late own support and resolution responses cannot enter a different signed-in account", async () => {
  const { session, hold, login, changeMe } = setup(); await login();
  const own = hold("GET", "/api/support/requests"), reading = assert.rejects(session.listSupportRequests(), { code: "authentication_superseded" }); await own.arrived.promise;
  const write = hold("POST", "/api/staff/requests/request-example/resolve"), resolving = assert.rejects(session.resolveSupportRequest(support.id, { note: "Private old account note" }, "old_account_resolution"), { code: "authentication_superseded" }); await write.arrived.promise;
  await session.logout(); changeMe({ account: { id: "next-member" }, staffRoles: [] }); await login();
  own.result.resolve(json({ items: [support] })); write.result.resolve(json({ request: support })); await Promise.all([reading, resolving]);
  assert.equal(session.getSnapshot().account.id, "next-member"); assert.deepEqual(session.getSnapshot().staffRoles, []);
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(support.body));
});

test("an expired support operation clears authority and every private screen scope", async () => {
  const { session, hold, login } = setup(); await login(); const scope = session.getSnapshot().mediaScope;
  const own = hold("GET", "/api/support/requests"), reading = assert.rejects(session.listSupportRequests(), { status: 401 }); await own.arrived.promise;
  own.result.resolve(json({ error: { code: "authentication_required" } }, 401)); await reading;
  assert.equal(session.getSnapshot().account, null); assert.deepEqual(session.getSnapshot().staffRoles, []); assert.ok(session.getSnapshot().mediaScope > scope);
});
