import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createIshaanServer } from "./http.mjs";
import { DEMO_MEMBERS } from "./store.mjs";

const A = "ISH-1001", B = "ISH-1002";
const path = id => `/api/pings/${encodeURIComponent(id)}/replies`;
const denied = [403, 409];

function login(store, id) {
  const challenge = store.requestOtp({ phone: DEMO_MEMBERS.find(member => member.id === id)?.phone ?? id });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional Reply Tester" }).token;
}

async function setup(t, options = {}) {
  const api = createIshaanServer({ seed: true, allowDevAuth: true, ...options });
  const base = await api.listen(0), tokens = new Map();
  let sequence = 0;
  t.after(() => api.close());
  const call = async (expected, actor, method, route, input, key, baseUrl = base) => {
    if (actor && !tokens.has(actor)) tokens.set(actor, login(api.store, actor));
    const response = await fetch(baseUrl + route, {
      method,
      headers: {
        ...(actor ? { Authorization: `Bearer ${tokens.get(actor)}` } : {}),
        ...(input === undefined ? {} : { "Content-Type": "application/json" }),
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    });
    const body = await response.json();
    if (expected !== null) assert.ok((Array.isArray(expected) ? expected : [expected]).includes(response.status), `${actor}: ${method} ${route} returned ${response.status}: ${JSON.stringify(body.error ?? {})}`);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return expected === null ? { status: response.status, body } : body;
  };
  const ping = (actor = "aarav", recipientId = "ananya", extra = {}) => api.store.send(actor, {
    fromCandidateId: A, toCandidateId: B, recipientId, templateId: "interest", requestId: `short_reply_ping_${++sequence}`, ...extra,
  }).ping;
  const mutual = (actor = "aarav", recipient = "ananya", extra = {}) => {
    const sent = ping(actor, recipient, extra);
    api.store.respond(recipient, sent.id, { response: "interested" });
    return sent;
  };
  const list = (actor, id, query = "", expected = 200) => call(expected, actor, "GET", path(id) + query);
  const send = (actor, id, body = "A fictional short reply.", fromCandidateId = A, expected = 201, key = `short_reply_message_${++sequence}`) => call(expected, actor, "POST", path(id), { fromCandidateId, body }, key);
  const close = (actor, id, fromCandidateId = A, expected = 200) => call(expected, actor, "POST", path(id) + "/close", { fromCandidateId });
  return { api, base, call, tokens, ping, mutual, list, send, close };
}

test("short replies unlock only on their own introduction's latest interested response", async t => {
  const { api, ping, list, send } = await setup(t);
  const first = ping(), second = ping();
  await send("aarav", first.id, "Before acceptance", A, denied);
  api.store.respond("ananya", first.id, { response: "later" });
  await send("aarav", first.id, "Still waiting", A, denied);
  api.store.respond("ananya", first.id, { response: "interested" });
  await send("aarav", first.id, "Hello, could we speak tomorrow?");
  await send("ananya", first.id, "Yes, tomorrow suits me.", B);
  assert.equal((await list("aarav", first.id)).total, 2);
  await send("aarav", second.id, "Another anchor has no acceptance", A, denied);
  assert.equal((await list("ananya", second.id)).total, 0);
  api.store.respond("ananya", first.id, { response: "later" });
  await send("ananya", first.id, "Acceptance withdrawn", B, denied);
  assert.equal((await list("ananya", first.id)).total, 2, "Changing interest does not delete the private historical exchange");
});

test("candidate-private replies never become visible to current or newly promoted managers", async t => {
  const { api, mutual, list, send, close } = await setup(t);
  const direct = mutual();
  await send("aarav", direct.id, "PRIVATE CANDIDATE TEXT");
  api.store.decideGrant("aarav", "g2", { status: "approved", level: "full" });
  for (const actor of ["suresh", "rekha", "neeta", "kavya"]) {
    assert.deepEqual(await list(actor, direct.id, "", 404), { error: { code: "not_found" } });
    await send(actor, direct.id, "Forbidden audience expansion", actor === "neeta" ? B : A, 404);
    await close(actor, direct.id, A, 404);
  }
  for (const actor of ["aarav", "ananya"]) {
    const page = await list(actor, direct.id);
    assert.equal(page.total, 1);
    assert.equal(page.items[0].body, "PRIVATE CANDIDATE TEXT");
  }
});

test("family replies retain exactly the original representatives and both candidates as their audience", async t => {
  const { api, mutual, list, send } = await setup(t);
  const family = mutual("suresh", "neeta");
  for (const [actor, side] of [["suresh", A], ["aarav", A], ["neeta", B], ["ananya", B]]) {
    await send(actor, family.id, `A fictional message from ${actor}`, side);
  }
  for (const actor of ["suresh", "aarav", "neeta", "ananya"]) assert.equal((await list(actor, family.id)).total, 4);
  api.store.decideGrant("aarav", "g2", { status: "approved", level: "full" });
  await list("rekha", family.id, "", 404);
  await list("kavya", family.id, "", 404);
  const messages = (await list("aarav", family.id)).items;
  assert.ok(messages.some(item => JSON.stringify(item).includes("Suresh Jain")), "The actual parent sender must remain identifiable");
  assert.ok(messages.some(item => JSON.stringify(item).includes("Neeta Jain")));
});

test("a representative with grants on both sides cannot cross their historical side to write or close", async t => {
  const { api, mutual, send, close, list } = await setup(t);
  const sent = mutual("suresh", "ananya");
  const extra = api.store.requestManager("suresh", B, { relation: "relative", relationDetails: "Fictional family acquaintance", level: "full" }).grant;
  api.store.decideGrant("ananya", extra.id, { status: "approved", level: "full" });
  assert.throws(() => api.store.respond("suresh", sent.id, { response: "interested" }), error => error.code === "permission", "A second grant cannot authorize the sender to accept their own introduction");
  await send("suresh", sent.id, "I represent the original sending side.", A);
  await send("suresh", sent.id, "Pretending to be the other side.", B, 403);
  await close("suresh", sent.id, B, 403);
  await send("aarav", sent.id, "Candidate also cannot switch sides.", B, 403);
  await send("ananya", sent.id, "Candidate recipient replies on her own side.", B);
  assert.equal((await list("suresh", sent.id)).total, 2);
});

test("revoking or downgrading either original representative freezes further replies for everyone without erasing history", async t => {
  for (const [grantId, grantOwner, status, level] of [["g1", "aarav", "revoked", "full"], ["g3", "ananya", "approved", "reader"]]) {
    await t.test(`${grantId} becomes ${status}/${level}`, async t => {
      const { api, mutual, send, list } = await setup(t);
      const sent = mutual("suresh", "neeta");
      await send("suresh", sent.id);
      api.store.decideGrant(grantOwner, grantId, { status, level });
      for (const [actor, side] of [["aarav", A], ["suresh", A], ["ananya", B], ["neeta", B]]) {
        await send(actor, sent.id, "Frozen conversation", side, denied);
        assert.equal((await list(actor, sent.id)).total, 1, actor);
      }
    });
  }
});

test("paused profiles, pair declines and explicit closure stop writes while keeping the existing audience's history", async t => {
  for (const condition of ["paused", "declined", "closed"]) {
    await t.test(condition, async t => {
      const { api, mutual, ping, send, list, close } = await setup(t);
      const sent = mutual();
      await send("aarav", sent.id, "Stored before the conversation stops");
      if (condition === "paused") api.store.updateProfile("ananya", B, { status: "paused" });
      if (condition === "declined") {
        const separate = ping();
        api.store.respond("ananya", separate.id, { response: "declined" });
      }
      if (condition === "closed") {
        await close("ananya", sent.id, B);
        await close("ananya", sent.id, B);
        api.store.respond("ananya", sent.id, { response: "later" });
        api.store.respond("ananya", sent.id, { response: "interested" });
      }
      await send("aarav", sent.id, "Must be rejected", A, denied);
      await send("ananya", sent.id, "Also rejected", B, denied);
      assert.equal((await list("aarav", sent.id)).total, 1);
      assert.equal((await list("ananya", sent.id)).items[0].body, "Stored before the conversation stops");
    });
  }
});

test("text validation accepts normalized Unicode code points and rejects oversized or misleading payloads", async t => {
  const { call, mutual, send, list } = await setup(t);
  const sent = mutual();
  await send("aarav", sent.id, "  Cafe\u0301 नमस्ते  ");
  await send("aarav", sent.id, "🙂".repeat(300));
  await send("aarav", sent.id, "Hello\r\nनमस्ते\rThank you");
  assert.equal((await list("ananya", sent.id)).items.find(item => item.body.includes("नमस्ते"))?.body, "Café नमस्ते");
  assert.ok((await list("ananya", sent.id)).items.some(item => item.body === "Hello\nनमस्ते\nThank you"), "Line endings are normalized while short multiline replies remain supported");
  const invalid = ["", " ", "🙂".repeat(301), "a\u0000b", "a\tb", "a\u202Eb", "a\u2066b", "a\ud800b", { text: "Not a string" }, 123];
  for (const [index, body] of invalid.entries()) await send("aarav", sent.id, body, A, 400, `short_reply_bad_body_${index}`);
  for (const fields of [{ senderId: "ananya" }, { audience: ["kavya"] }, { recipientId: "suresh" }, { createdAt: "2026-01-01" }, { html: "<b>hidden</b>" }]) {
    await call(400, "aarav", "POST", path(sent.id), { fromCandidateId: A, body: "A reply", ...fields }, `short_reply_forged_${Object.keys(fields)[0]}`);
  }
  await call(400, "aarav", "POST", path(sent.id), { fromCandidateId: A, body: "Missing idempotency" });
  assert.equal((await list("ananya", sent.id)).total, 3);
});

test("reply pagination is stable and authorization precedes totals, offsets and direct identifier reads", async t => {
  const { call, mutual, send, list } = await setup(t, { now: () => Date.UTC(2026, 11, 19) });
  const sent = mutual();
  for (const body of ["First", "Second", "Third"]) await send("aarav", sent.id, body);
  const complete = await list("ananya", sent.id), paged = [];
  for (let offset = 0; offset < 3; offset++) {
    const page = await list("ananya", sent.id, `?limit=1&offset=${offset}`);
    assert.equal(page.total, 3);
    assert.equal(page.items.length, 1);
    paged.push(page.items[0]);
  }
  assert.deepEqual(paged, complete.items);
  const beyond = await list("ananya", sent.id, "?limit=1&offset=999");
  assert.equal(beyond.total, 3);
  assert.deepEqual(beyond.items, []);
  for (const query of ["?limit=1&limit=2", "?offset=-1", "?limit=1.1", "?limit=101", "?accountId=aarav"]) await list("aarav", sent.id, query, 400);
  await list("kavya", sent.id, "?limit=1&offset=999", 404);
  await list("aarav", "fictional_unknown", "", 404);
  await call(401, null, "GET", path(sent.id));
});

test("the daily quota is shared by a candidate pair's side across anchors and representatives and resets at India midnight", async t => {
  let now = Date.UTC(2026, 11, 19, 18, 29, 59);
  const { mutual, send, list } = await setup(t, { now: () => now });
  const direct = mutual(), family = mutual("suresh", "neeta"), reverse = mutual("ananya", "aarav", { fromCandidateId: B, toCandidateId: A });
  for (let index = 0; index < 10; index++) {
    const anchor = [direct, family, reverse][index % 3];
    await send(index % 3 === 1 ? "suresh" : "aarav", anchor.id, `Daily reply ${index}`, A);
  }
  await send("aarav", family.id, "Eleventh reply from a different anchor", A, [409, 429]);
  await send("ananya", direct.id, "Opposite side retains its own allowance", B);
  assert.equal((await list("aarav", direct.id)).total + (await list("aarav", family.id)).total + (await list("aarav", reverse.id)).total, 11);
  now += 2000;
  await send("suresh", family.id, "A fresh India calendar day", A);
  assert.equal((await list("suresh", family.id)).total, 4);
});

test("explicit closure remains available before acceptance or after the other representative loses access and affects only its anchor", async t => {
  const { api, ping, mutual, close, send, list } = await setup(t);
  const unopened = ping();
  await close("ananya", unopened.id, B);
  api.store.respond("ananya", unopened.id, { response: "interested" });
  await send("aarav", unopened.id, "Closed before acceptance", A, 409);
  const direct = mutual();
  await send("aarav", direct.id, "Another introduction remains open");
  const family = mutual("suresh", "neeta");
  api.store.decideGrant("aarav", "g1", { status: "revoked", level: "full" });
  await close("suresh", family.id, A, 403);
  await close("neeta", family.id, B);
  assert.equal((await list("ananya", family.id)).context.closed, true);
  assert.equal((await list("ananya", direct.id)).context.closed, false);
});

test("same-key retries insert once, changed bodies conflict, and retries recheck current authority", async t => {
  const { api, mutual, send, list, close } = await setup(t);
  const sent = mutual("suresh", "neeta"), key = "short_reply_uncertain_result";
  const replies = await Promise.all(Array.from({ length: 8 }, () => send("suresh", sent.id, "Delivered exactly once", A, [200, 201], key)));
  assert.ok(replies.every(result => JSON.stringify(result) === JSON.stringify(replies[0])));
  assert.equal((await list("aarav", sent.id)).total, 1);
  await send("suresh", sent.id, "Reusing a key for different content", A, 409, key);
  api.store.decideGrant("aarav", "g1", { status: "revoked", level: "full" });
  await send("suresh", sent.id, "Delivered exactly once", A, denied, key);
  assert.equal((await list("suresh", sent.id)).total, 1);
  // Another conversation proves a committed retry cannot reopen an explicit closure.
  const direct = mutual();
  await send("aarav", direct.id, "Closed retry", A, 201, "short_reply_closed_retry");
  await close("ananya", direct.id, B);
  await send("aarav", direct.id, "Closed retry", A, denied, "short_reply_closed_retry");
});

test("concurrent service connections share an atomic daily quota and messages persist across reopening", async t => {
  const directory = mkdtempSync(join(tmpdir(), "ishaan-short-replies-")), dbPath = join(directory, "fixture.sqlite");
  const { api, call, mutual, list } = await setup(t, { dbPath });
  const other = createIshaanServer({ dbPath, allowDevAuth: true }), secondBase = await other.listen(0);
  t.after(async () => { await other.close(); rmSync(directory, { recursive: true, force: true }); });
  const sent = mutual();
  const attempts = await Promise.all(Array.from({ length: 15 }, (_, index) => call(null, "aarav", "POST", path(sent.id), { fromCandidateId: A, body: `Concurrent reply ${index}` }, `short_reply_racing_${index}`, index % 2 ? secondBase : undefined)));
  assert.equal(attempts.filter(result => result.status === 201).length, 10);
  assert.equal(attempts.filter(result => [409, 429].includes(result.status)).length, 5);
  assert.equal((await list("ananya", sent.id)).total, 10);
  assert.deepEqual(api.store.db.prepare("PRAGMA foreign_key_check").all(), []);
  const reopened = createIshaanServer({ dbPath, allowDevAuth: true });
  const thirdBase = await reopened.listen(0);
  try { assert.equal((await call(200, "ananya", "GET", path(sent.id), undefined, undefined, thirdBase)).total, 10); }
  finally { await reopened.close(); }
});

test("message notifications omit text and contacts, preserve the exact audience, and keep read status account-local", async t => {
  const { call, mutual, send } = await setup(t);
  const direct = mutual(), family = mutual("suresh", "neeta");
  await send("aarav", direct.id, "PRIVATE MESSAGE NEVER IN THE NOTIFICATION");
  await send("suresh", family.id, "FAMILY MESSAGE NEVER IN THE NOTIFICATION");
  const expected = { aarav: 1, ananya: 2, suresh: 0, neeta: 1, rekha: 0, kavya: 0 };
  for (const [actor, count] of Object.entries(expected)) {
    const notifications = await call(200, actor, "GET", "/api/notifications");
    const events = notifications.items.filter(item => item.type === "message");
    assert.equal(events.length, count, actor);
    assert.ok(!JSON.stringify(notifications).includes("MESSAGE NEVER IN THE NOTIFICATION"));
    for (const event of events) for (const key of ["body", "phone", "contact", "audience", "senderId", "actorId", "token", "requestId"]) assert.equal(Object.hasOwn(event, key), false, key);
  }
  const incoming = (await call(200, "ananya", "GET", "/api/notifications")).items.find(item => item.type === "message" && item.pingId === family.id);
  assert.ok(incoming);
  const readPath = `/api/notifications/${encodeURIComponent(incoming.id)}/read`;
  await call(200, "ananya", "POST", readPath, {});
  await call(200, "ananya", "POST", readPath, {});
  await call(404, "rekha", "POST", readPath, {});
  assert.equal((await call(200, "ananya", "GET", "/api/notifications")).items.find(item => item.id === incoming.id).read, true);
  assert.equal((await call(200, "neeta", "GET", "/api/notifications")).items.find(item => item.id === incoming.id).read, false);
});

test("logout while a reply body is streaming prevents creation and subsequent private reads", async t => {
  const { api, base, call, tokens, mutual, list } = await setup(t);
  const sent = mutual();
  await list("aarav", sent.id);
  const body = JSON.stringify({ fromCandidateId: A, body: "This must never be committed" });
  let began;
  const arrived = new Promise(resolve => { began = resolve; });
  api.server.once("request", () => began());
  const finished = new Promise((resolve, reject) => {
    const outgoing = request(base + path(sent.id), {
      method: "POST", headers: { Authorization: `Bearer ${tokens.get("aarav")}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "Idempotency-Key": "short_reply_stream_logout" },
    }, response => { response.resume(); response.once("end", () => resolve(response.statusCode)); });
    outgoing.once("error", reject);
    outgoing.write(body.slice(0, -1));
    arrived.then(() => { api.store.logout(tokens.get("aarav")); outgoing.end(body.slice(-1)); }).catch(reject);
  });
  assert.equal(await finished, 401);
  assert.equal((await list("ananya", sent.id)).total, 0);
  await call(401, "aarav", "GET", path(sent.id));
});
