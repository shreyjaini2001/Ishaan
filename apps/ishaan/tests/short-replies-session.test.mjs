import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "../src/api-client.mjs";
import { createConnectedSession } from "../src/connected-session.mjs";

const token = "f".repeat(64), pingId = "fictional-private-ping", route = `/api/pings/${pingId}/replies`;
const profile = { id: "ISH-fictional", name: "Fictional Candidate", status: "active" };
const account = { id: "fictional-candidate", candidateId: profile.id };
const parent = { id: "fictional-parent", candidateId: null };
const membership = (actor = account, level = "candidate") => ({ account: actor, membership: "member", represented: [{ profile, level, permissions: { send: true } }], grants: [] });
const input = { fromCandidateId: profile.id, body: "A PRIVATE FICTIONAL MESSAGE" };
const reply = { id: "fictional-message", pingId, ...input };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function setup(initial = membership()) {
  let me = initial, sequence = 0;
  const queued = new Map(), requests = [];
  const client = createApiClient({ baseUrl: "http://127.0.0.1:8787", fetchImpl: async (url, options) => {
    const parsed = new URL(url), path = parsed.pathname, id = `${options.method} ${path}`;
    requests.push({ url: parsed, options });
    if (queued.has(id)) {
      const pending = queued.get(id); queued.delete(id);
      assert.equal(options.headers.Authorization, `Bearer ${token}`);
      assert.equal(options.credentials, "omit");
      assert.equal(options.cache, "no-store");
      assert.ok(!url.includes(token));
      pending.arrived.resolve({ url: parsed, options });
      return pending.result.promise;
    }
    if (path === "/api/health") return json({ mode: "local-development", authentication: "development-otp-no-sms" });
    if (path === "/api/dev/otp/request") return json({ challengeId: "fictional", devCode: "123456" });
    if (path === "/api/dev/otp/verify") return json({ token, account: me.account });
    if (path === "/api/auth/logout") return json({ ok: true });
    if (path === "/api/me") return json(me);
    if (["/api/profiles", "/api/saved", "/api/pings", "/api/catalogue/parivaars"].includes(path)) return json({ items: [], total: 0 });
    throw new Error(`Unexpected ${id}`);
  } });
  const session = createConnectedSession({ client, requestId: () => `short_reply_client_key_${++sequence}` });
  const hold = (method, path = route) => {
    const pending = { arrived: deferred(), result: deferred() };
    queued.set(`${method} ${path}`, pending);
    return pending;
  };
  const signIn = async () => {
    assert.ok(await session.requestOtp("+19995550792"));
    assert.ok(await session.verifyOtp("123456", "Fictional Reply Tester"));
  };
  return { client, session, hold, signIn, requests, changeMe: value => { me = value; } };
}

test("short reply methods send authenticated pagination, side and closure bodies without persisting message text", async () => {
  const { session, hold, signIn } = setup();
  await signIn();
  const reading = hold("GET"), pageTask = session.listShortReplies(pingId, { limit: 3, offset: 2 });
  const pageRequest = await reading.arrived.promise;
  assert.deepEqual(Object.fromEntries(pageRequest.url.searchParams), { limit: "3", offset: "2" });
  const page = { items: [reply], total: 1, limit: 3, offset: 2, context: { pingId, mutual: true } };
  reading.result.resolve(json(page));
  assert.deepEqual(await pageTask, page);
  const writing = hold("POST"), writeTask = session.sendShortReply(pingId, input);
  const writeRequest = await writing.arrived.promise;
  assert.deepEqual(JSON.parse(writeRequest.options.body), input);
  assert.ok(writeRequest.options.headers["Idempotency-Key"]);
  writing.result.resolve(json({ reply }, 201));
  assert.deepEqual(await writeTask, { reply });
  const closing = hold("POST", route + "/close"), closeTask = session.closeReplyConversation(pingId, profile.id);
  assert.deepEqual(JSON.parse((await closing.arrived.promise).options.body), { fromCandidateId: profile.id });
  closing.result.resolve(json({ context: { closed: true } }));
  assert.deepEqual(await closeTask, { context: { closed: true } });
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(input.body), "Private reply records must stay in the account-and-authority-scoped view");
});

test("uncertain reply delivery reuses its key while distinct anchors, sides and successful sends use distinct keys", async () => {
  const { session, hold, signIn } = setup();
  await signIn();
  const first = hold("POST"), firstTask = assert.rejects(session.sendShortReply(pingId, input));
  const originalKey = (await first.arrived.promise).options.headers["Idempotency-Key"];
  first.result.reject(new TypeError("Fictional interrupted connection"));
  await firstTask;
  const retry = hold("POST"), retryTask = session.sendShortReply(pingId, input);
  assert.equal((await retry.arrived.promise).options.headers["Idempotency-Key"], originalKey);
  retry.result.resolve(json({ reply }, 201));
  await retryTask;
  for (const [anchor, payload] of [[pingId, input], ["fictional-other-ping", input], [pingId, { ...input, fromCandidateId: "ISH-other-side" }]]) {
    const pending = hold("POST", `/api/pings/${anchor}/replies`), task = session.sendShortReply(anchor, payload);
    assert.notEqual((await pending.arrived.promise).options.headers["Idempotency-Key"], originalKey);
    pending.result.resolve(json({ reply: { ...reply, ...payload } }, 201));
    await task;
  }
});

test("deterministic reply validation failures release the retry key and preserve the signed-in account", async () => {
  const { session, hold, signIn } = setup();
  await signIn();
  const invalid = hold("POST"), rejected = assert.rejects(session.sendShortReply(pingId, input), { code: "reply_invalid_body" });
  const key = (await invalid.arrived.promise).options.headers["Idempotency-Key"];
  invalid.result.resolve(json({ error: { code: "reply_invalid_body", fields: ["body"] } }, 400));
  await rejected;
  const corrected = hold("POST"), result = session.sendShortReply(pingId, input);
  assert.notEqual((await corrected.arrived.promise).options.headers["Idempotency-Key"], key);
  corrected.result.resolve(json({ reply }, 201));
  await result;
  assert.equal(session.getSnapshot().account.id, account.id);
});

test("late reply lists, sends and closures cannot enter a replacement login on a shared device", async () => {
  const { session, hold, signIn, changeMe } = setup();
  await signIn();
  const reads = hold("GET"), writes = hold("POST"), closes = hold("POST", route + "/close");
  const tasks = [
    assert.rejects(session.listShortReplies(pingId), { code: "authentication_superseded" }),
    assert.rejects(session.sendShortReply(pingId, input), { code: "authentication_superseded" }),
    assert.rejects(session.closeReplyConversation(pingId, profile.id), { code: "authentication_superseded" }),
  ];
  await Promise.all([reads.arrived.promise, writes.arrived.promise, closes.arrived.promise]);
  changeMe({ account: { id: "fictional-new-login", candidateId: null }, membership: "setup", represented: [], grants: [] });
  await signIn();
  reads.result.resolve(json({ items: [reply], total: 1 }));
  writes.result.resolve(json({ reply }, 201));
  closes.result.resolve(json({ context: { closed: true } }));
  await Promise.all(tasks);
  assert.equal(session.getSnapshot().account.id, "fictional-new-login");
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(input.body));
});

test("a newly learned reply denial invalidates pending private reads under the same login", async () => {
  const { session, hold, signIn, changeMe } = setup(membership(parent, "full"));
  await signIn();
  const reading = hold("GET"), task = assert.rejects(session.listShortReplies(pingId), { code: "authentication_superseded" });
  await reading.arrived.promise;
  changeMe({ account: parent, membership: "setup", represented: [], grants: [] });
  const writing = hold("POST"), blocked = assert.rejects(session.sendShortReply(pingId, input), { code: "permission" });
  await writing.arrived.promise;
  writing.result.resolve(json({ error: { code: "permission" } }, 403));
  await blocked;
  reading.result.resolve(json({ items: [reply], total: 1 }));
  await task;
  assert.equal(session.getSnapshot().membership, "setup");
  assert.deepEqual(session.getSnapshot().represented, []);
});

test("reply-session expiry clears the same account after a concurrent refresh and does not poison a newer login", async () => {
  const { session, hold, signIn, changeMe } = setup();
  await signIn();
  const old = hold("GET"), expired = assert.rejects(session.listShortReplies(pingId), { code: "authentication_required" });
  await old.arrived.promise;
  assert.ok(await session.refresh());
  old.result.resolve(json({ error: { code: "authentication_required" } }, 401));
  await expired;
  assert.equal(session.getSnapshot().phase, "signedOut");
  await signIn();
  const previous = hold("GET"), superseded = assert.rejects(session.listShortReplies(pingId), { code: "authentication_superseded" });
  await previous.arrived.promise;
  changeMe(membership({ id: "fictional-next-login", candidateId: profile.id }));
  await signIn();
  previous.result.resolve(json({ error: { code: "authentication_required" } }, 401));
  await superseded;
  assert.equal(session.getSnapshot().account.id, "fictional-next-login");
  assert.equal(session.getSnapshot().phase, "ready");
});

test("logout immediately rejects pending short replies and clears uncertain retry keys before another login", async () => {
  const { session, hold, signIn } = setup();
  await signIn();
  const pending = hold("POST"), result = assert.rejects(session.sendShortReply(pingId, input), { code: "authentication_superseded" });
  const before = (await pending.arrived.promise).options.headers["Idempotency-Key"];
  await session.logout();
  pending.result.resolve(json({ reply }, 201));
  await result;
  await assert.rejects(session.listShortReplies(pingId), { code: "authentication_required" });
  await signIn();
  const next = hold("POST"), later = session.sendShortReply(pingId, input);
  assert.notEqual((await next.arrived.promise).options.headers["Idempotency-Key"], before);
  next.result.resolve(json({ reply }, 201));
  await later;
});
