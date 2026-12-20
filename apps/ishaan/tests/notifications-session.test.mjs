import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "../src/api-client.mjs";
import { createConnectedSession } from "../src/connected-session.mjs";

const profile = { id: "ISH-notification-test", name: "Fictional Candidate", status: "active" };
const account = { id: "notification-candidate", candidateId: profile.id };
const membership = (actor = account) => ({ account: actor, membership: "member", represented: [{ profile, level: "candidate", permissions: { edit: true } }], grants: [] });
const ping = { id: "fictional_private_interest", fromCandidateId: profile.id, toCandidateId: "ISH-other", fromCandidateName: "Fictional Candidate", toCandidateName: "Fictional Recipient" };
const event = { id: `interest:${ping.id}`, type: "interest", pingId: ping.id, read: false };
const notifications = { items: [event], total: 1, unreadCount: 1, limit: 20, offset: 0 };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function setup({ initial = membership(), initialPings = [] } = {}) {
  let me = initial, currentToken = "a".repeat(64), signInCount = 0;
  const pending = new Map();
  const client = createApiClient({ baseUrl: "http://127.0.0.1:8787", fetchImpl: async (url, options) => {
    const parsed = new URL(url), path = parsed.pathname, key = `${options.method} ${path}`;
    if (pending.has(key)) {
      const queued = pending.get(key); pending.delete(key);
      assert.equal(options.headers.Authorization, `Bearer ${currentToken}`);
      assert.equal(options.credentials, "omit");
      assert.equal(options.cache, "no-store");
      assert.equal(options.redirect, "error");
      assert.ok(!url.includes(currentToken));
      queued.arrived.resolve({ url: parsed, options });
      return queued.result.promise;
    }
    if (path === "/api/health") return json({ mode: "local-development", authentication: "development-otp-no-sms" });
    if (path === "/api/dev/otp/request") return json({ challengeId: "fixture", devCode: "123456" });
    if (path === "/api/dev/otp/verify") {
      currentToken = (++signInCount).toString(16).padStart(64, "0");
      return json({ token: currentToken, account: me.account });
    }
    if (path === "/api/auth/logout") return json({ ok: true });
    if (path === "/api/me") return json(me);
    if (["/api/profiles", "/api/saved", "/api/catalogue/parivaars"].includes(path)) return json({ items: [], total: 0 });
    if (path === "/api/pings") return json({ items: initialPings });
    throw new Error(`Unexpected request ${key}`);
  } });
  const session = createConnectedSession({ client });
  return {
    session, client,
    changeMe: value => { me = value; },
    hold(method, path) {
      const queued = { arrived: deferred(), result: deferred() };
      pending.set(`${method} ${path}`, queued);
      return queued;
    },
    async signIn() {
      assert.ok(await session.requestOtp("+19995550792"));
      assert.ok(await session.verifyOtp("123456", "Fictional Reviewer"));
    },
  };
}

test("notification client uses authenticated scoped requests with encoded IDs and no body actor overrides", async () => {
  const { session, signIn, hold } = setup();
  await signIn();
  const list = hold("GET", "/api/notifications"), reading = session.listNotifications({ limit: 7, offset: 2 });
  assert.deepEqual(Object.fromEntries((await list.arrived.promise).url.searchParams), { limit: "7", offset: "2" });
  list.result.resolve(json(notifications));
  assert.deepEqual(await reading, notifications);
  const mark = hold("POST", `/api/notifications/${encodeURIComponent(event.id)}/read`), marking = session.markNotificationRead(event.id);
  assert.deepEqual(JSON.parse((await mark.arrived.promise).options.body), {});
  mark.result.resolve(json({ ok: true }));
  assert.deepEqual(await marking, { ok: true });
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(event.id), "Notifications remain in their scoped view rather than shared session storage");
  const get = hold("GET", `/api/pings/${ping.id}`), loading = session.loadPing(ping.id);
  await get.arrived.promise;
  get.result.resolve(json({ ping }));
  assert.deepEqual(await loading, { ping });
  assert.deepEqual(session.getSnapshot().pings, [ping]);
});

test("late notification reads and read receipts cannot cross a shared-device account switch", async () => {
  const { session, signIn, hold, changeMe } = setup();
  await signIn();
  const list = hold("GET", "/api/notifications"), mark = hold("POST", `/api/notifications/${encodeURIComponent(event.id)}/read`);
  const rejected = [
    assert.rejects(session.listNotifications(), { code: "authentication_superseded" }),
    assert.rejects(session.markNotificationRead(event.id), { code: "authentication_superseded" }),
  ];
  await Promise.all([list.arrived.promise, mark.arrived.promise]);
  changeMe({ account: { id: "next-fictional-user", candidateId: null }, membership: "setup", represented: [], grants: [] });
  await signIn();
  list.result.resolve(json(notifications));
  mark.result.resolve(json({ ok: true }));
  await Promise.all(rejected);
  assert.equal(session.getSnapshot().account.id, "next-fictional-user");
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(event.id));
  assert.deepEqual(session.getSnapshot().pings, []);
});

test("a late interest detail cannot reopen a previous account's conversation after logout and login", async () => {
  const { session, signIn, hold, changeMe } = setup();
  await signIn();
  const detail = hold("GET", `/api/pings/${ping.id}`), loading = session.loadPing(ping.id);
  await detail.arrived.promise;
  await session.logout();
  changeMe(membership({ id: "another-fictional-candidate", candidateId: "ISH-another" }));
  await signIn();
  detail.result.resolve(json({ ping }));
  assert.equal(await loading, null);
  assert.equal(session.getSnapshot().account.id, "another-fictional-candidate");
  assert.deepEqual(session.getSnapshot().pings, []);
  assert.equal(session.getSnapshot().error, null);
});

test("learned authority loss rejects pending notification counts, read updates and interest detail together", async () => {
  const { session, signIn, hold, changeMe } = setup();
  await signIn();
  const list = hold("GET", "/api/notifications"), mark = hold("POST", `/api/notifications/${encodeURIComponent(event.id)}/read`), detail = hold("GET", `/api/pings/${ping.id}`);
  const reading = assert.rejects(session.listNotifications(), { code: "authentication_superseded" });
  const marking = assert.rejects(session.markNotificationRead(event.id), { code: "authentication_superseded" });
  const loading = session.loadPing(ping.id);
  await Promise.all([list.arrived.promise, mark.arrived.promise, detail.arrived.promise]);
  changeMe({ account, membership: "setup", represented: [], grants: [] });
  const denied = hold("GET", "/api/notifications"), failing = assert.rejects(session.listNotifications(), { code: "permission" });
  await denied.arrived.promise;
  denied.result.resolve(json({ error: { code: "permission" } }, 403));
  await failing;
  list.result.resolve(json(notifications)); mark.result.resolve(json({ ok: true })); detail.result.resolve(json({ ping }));
  await Promise.all([reading, marking]);
  assert.equal(await loading, null);
  assert.deepEqual(session.getSnapshot().pings, []);
  assert.equal(session.getSnapshot().membership, "setup");
});

test("an expired notification request invalidates the same login after a successful authority refresh", async () => {
  const { session, signIn, hold } = setup();
  await signIn();
  const pending = hold("GET", "/api/notifications"), reading = assert.rejects(session.listNotifications(), { code: "authentication_required" });
  await pending.arrived.promise;
  assert.ok(await session.refresh());
  pending.result.resolve(json({ error: { code: "authentication_required" } }, 401));
  await reading;
  assert.equal(session.getSnapshot().phase, "signedOut");
  assert.equal(session.getSnapshot().account, null);
  assert.deepEqual(session.getSnapshot().pings, []);
});

test("a previous account's delayed authentication failure cannot sign out the new account", async () => {
  const { session, signIn, hold, changeMe } = setup();
  await signIn();
  const pending = hold("GET", "/api/notifications"), reading = assert.rejects(session.listNotifications(), { code: "authentication_superseded" });
  await pending.arrived.promise;
  changeMe(membership({ id: "new-session-member", candidateId: "ISH-new-session" }));
  await signIn();
  pending.result.resolve(json({ error: { code: "authentication_required" } }, 401));
  await reading;
  assert.equal(session.getSnapshot().phase, "ready");
  assert.equal(session.getSnapshot().account.id, "new-session-member");
  assert.equal(session.getSnapshot().error, null);
});

test("opening an older notified interest does not skip the next inbox page and repeated loads deduplicate it", async () => {
  const first = Array.from({ length: 20 }, (_, index) => ({ ...ping, id: `fictional-page-${index}` }));
  const second = Array.from({ length: 20 }, (_, index) => ({ ...ping, id: `fictional-page-${index + 20}` }));
  const old = second[19];
  const { session, signIn, hold } = setup({ initialPings: first });
  await signIn();
  for (let attempt = 0; attempt < 2; attempt++) {
    const detail = hold("GET", `/api/pings/${old.id}`), loading = session.loadPing(old.id);
    await detail.arrived.promise; detail.result.resolve(json({ ping: old })); await loading;
  }
  assert.equal(session.getSnapshot().pings.length, 21);
  const more = hold("GET", "/api/pings"), loading = session.loadPings(true);
  assert.equal((await more.arrived.promise).url.searchParams.get("offset"), "20");
  more.result.resolve(json({ items: second }));
  await loading;
  assert.equal(session.getSnapshot().pings.length, 40);
  assert.deepEqual(new Set(session.getSnapshot().pings.map(item => item.id)), new Set([...first, ...second].map(item => item.id)));
  const last = hold("GET", "/api/pings"), ending = session.loadPings(true);
  assert.equal((await last.arrived.promise).url.searchParams.get("offset"), "40");
  last.result.resolve(json({ items: [] }));
  await ending;
  assert.equal(session.getSnapshot().hasMorePings, false);
});

test("an inaccessible or mismatched interest detail never enters the inbox", async () => {
  const { session, signIn, hold } = setup();
  await signIn();
  const wrong = hold("GET", `/api/pings/${ping.id}`), mismatched = session.loadPing(ping.id);
  await wrong.arrived.promise;
  wrong.result.resolve(json({ ping: { ...ping, id: "unexpected-interest" } }));
  assert.equal(await mismatched, null);
  assert.equal(session.getSnapshot().error.code, "invalid_response");
  assert.deepEqual(session.getSnapshot().pings, []);
  const denied = hold("GET", `/api/pings/${ping.id}`), inaccessible = session.loadPing(ping.id);
  await denied.arrived.promise;
  denied.result.resolve(json({ error: { code: "not_found" } }, 404));
  assert.equal(await inaccessible, null);
  assert.deepEqual(session.getSnapshot().pings, []);
});
