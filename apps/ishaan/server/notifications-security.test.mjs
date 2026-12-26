import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createIshaanServer } from "./http.mjs";
import { IshaanStore, DEMO_MEMBERS, SCHEMA_VERSION } from "./store.mjs";

function login(store, id) {
  const challenge = store.requestOtp({ phone: DEMO_MEMBERS.find(member => member.id === id).phone });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional security tester" });
}
const input = (requestId, recipientId = "ananya", fromCandidateId = "ISH-1001", toCandidateId = "ISH-1002") => ({
  requestId, recipientId, fromCandidateId, toCandidateId, templateId: "contact",
});
const ids = rows => rows.map(row => row.id).sort();
async function start(t, options = {}) {
  const api = createIshaanServer({ seed: true, allowDevAuth: true, ...options });
  const base = await api.listen(0);
  t.after(() => api.close());
  const call = async (token, path, body) => {
    const response = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    assert.equal(response.headers.get("cache-control"), "no-store");
    return { status: response.status, body: await response.json() };
  };
  return { api, base, call };
}

test("HTTP notification and individual interest audiences remain exact across private, parent and unrelated exchanges", async t => {
  const { api, call } = await start(t);
  const tokens = Object.fromEntries(DEMO_MEMBERS.map(member => [member.id, login(api.store, member.id).token]));
  const privatePing = api.store.send("aarav", input("security_private_pair")).ping;
  const familyPing = api.store.send("suresh", input("security_parent_pair", "neeta")).ping;
  const mixedPing = api.store.send("aarav", input("security_mixed_pair", "neeta")).ping;
  const unrelatedPing = api.store.send("kavya", input("security_unrelated_pair", "rhea", "ISH-1003", "ISH-1004")).ping;
  api.store.respond("ananya", privatePing.id, { response: "later" });
  api.store.respond("neeta", familyPing.id, { response: "interested" });
  api.store.respond("ananya", mixedPing.id, { response: "later" });
  const interest = ping => `interest:${ping.id}`;
  const response = ping => `response:${ping.id}:1`;
  const expected = {
    aarav: [interest(familyPing), response(privatePing), response(familyPing), response(mixedPing)],
    ananya: [interest(privatePing), interest(familyPing), interest(mixedPing), response(familyPing)],
    suresh: [response(familyPing)], neeta: [interest(familyPing), interest(mixedPing), response(mixedPing)],
    rekha: [], kavya: [], rhea: [interest(unrelatedPing)], nisha: [], dev: [], mihir: [],
  };
  const audiences = new Map([
    [privatePing.id, ["aarav", "ananya"]], [familyPing.id, ["aarav", "ananya", "suresh", "neeta"]],
    [mixedPing.id, ["aarav", "ananya", "neeta"]], [unrelatedPing.id, ["kavya", "rhea"]],
  ]);
  for (const [actor, token] of Object.entries(tokens)) {
    const page = await call(token, "/api/notifications?limit=1&offset=0");
    assert.equal(page.status, 200);
    assert.equal(page.body.total, expected[actor].length, actor);
    assert.equal(page.body.unreadCount, expected[actor].length, actor);
    const events = [];
    for (let offset = 0; offset < expected[actor].length; offset++) {
      const next = (await call(token, `/api/notifications?limit=1&offset=${offset}`)).body;
      assert.equal(next.total, expected[actor].length);
      assert.equal(next.items.length, 1);
      events.push(next.items[0]);
    }
    assert.deepEqual(ids(events), [...expected[actor]].sort(), actor);
    const beyond = (await call(token, "/api/notifications?limit=1&offset=999")).body;
    assert.deepEqual(beyond.items, []);
    assert.equal(beyond.total, expected[actor].length);
    for (const event of events) {
      for (const privateKey of ["contact", "phone", "audience", "templateId", "senderId", "recipientId", "actorId", "requestId", "token"])
        assert.equal(Object.hasOwn(event, privateKey), false, `Notification projection must omit ${privateKey}`);
    }
    for (const ping of [privatePing, familyPing, mixedPing, unrelatedPing]) {
      const detail = await call(token, `/api/pings/${ping.id}`);
      const allowed = audiences.get(ping.id).includes(actor);
      assert.equal(detail.status, allowed ? 200 : 404, `${actor}: ${ping.id}`);
      if (allowed) assert.equal(detail.body.ping.id, ping.id);
      else assert.deepEqual(detail.body, { error: { code: "not_found" } });
    }
  }
});

test("notification read state is account-local and inaccessible or forged event identifiers cannot alter it", async t => {
  const { api, call } = await start(t);
  const actors = ["aarav", "ananya", "suresh", "neeta", "rekha", "kavya"];
  const tokens = Object.fromEntries(actors.map(id => [id, login(api.store, id).token]));
  const sent = api.store.send("suresh", input("security_read_isolation", "neeta")).ping;
  const event = `interest:${sent.id}`, path = `/api/notifications/${encodeURIComponent(event)}/read`;
  for (const actor of ["suresh", "rekha", "kavya"]) {
    assert.equal((await call(tokens[actor], path, {})).status, 404);
  }
  for (const badBody of [{ accountId: "ananya" }, { actorId: "ananya" }, { read: true }, { pingId: sent.id }]) {
    assert.equal((await call(tokens.aarav, path, badBody)).status, 400);
  }
  assert.equal((await call(tokens.aarav, path, {})).status, 200);
  assert.equal((await call(tokens.aarav, path, {})).status, 200);
  assert.equal(api.store.db.prepare("SELECT count(*) AS n FROM notification_reads").get().n, 1);
  assert.equal((await call(tokens.aarav, "/api/notifications")).body.unreadCount, 0);
  for (const actor of ["ananya", "neeta"]) {
    const visible = (await call(tokens[actor], "/api/notifications")).body;
    assert.equal(visible.unreadCount, 1);
    assert.equal(visible.items[0].read, false);
  }
  const notification = (await call(tokens.aarav, "/api/notifications")).body.items[0];
  assert.equal(Object.hasOwn(notification, "readBy"), false);
  for (const id of ["interest:unknown", `response:${sent.id}:1`, "interest:", "interest:x/../../pings", "response:x:9007199254740993", "interest:%00"]) {
    assert.equal((await call(tokens.aarav, `/api/notifications/${encodeURIComponent(id)}/read`, {})).status, 404);
  }
  assert.equal(api.store.db.prepare("SELECT count(*) AS n FROM notification_reads").get().n, 1);
});

test("grant elevation does not reveal old candidate-private messages and revoked representatives retain only their historical exchanges", async t => {
  const { api, call } = await start(t);
  const tokens = Object.fromEntries(["aarav", "ananya", "suresh", "rekha"].map(id => [id, login(api.store, id).token]));
  const privatePing = api.store.send("aarav", input("security_before_elevation")).ping;
  const familyPing = api.store.send("suresh", input("security_before_revocation", "neeta")).ping;
  api.store.respond("neeta", familyPing.id, { response: "later" });
  api.store.decideGrant("aarav", "g2", { level: "full", status: "approved" });
  api.store.decideGrant("aarav", "g1", { level: "full", status: "revoked" });
  const laterPing = api.store.send("aarav", input("security_after_revocation")).ping;
  for (const ping of [privatePing, familyPing, laterPing]) {
    assert.equal((await call(tokens.rekha, `/api/pings/${ping.id}`)).status, 404);
  }
  assert.equal((await call(tokens.rekha, "/api/notifications")).body.total, 0);
  for (const ping of [privatePing, laterPing]) assert.equal((await call(tokens.suresh, `/api/pings/${ping.id}`)).status, 404);
  assert.equal((await call(tokens.suresh, `/api/pings/${familyPing.id}`)).status, 200);
  assert.deepEqual(ids((await call(tokens.suresh, "/api/notifications")).body.items), [`response:${familyPing.id}:1`]);
  assert.equal((await call(tokens.suresh, `/api/pings/${familyPing.id}/response`, { response: "interested" })).status, 403);
});

test("a replaced response changes unread identity and historical role even at the same timestamp", async t => {
  const { api, call } = await start(t, { now: () => Date.UTC(2026, 11, 19) });
  const tokens = Object.fromEntries(["aarav", "ananya", "neeta"].map(id => [id, login(api.store, id).token]));
  const sent = api.store.send("suresh", input("security_response_replacement", "neeta")).ping;
  api.store.respond("neeta", sent.id, { response: "later" });
  const old = (await call(tokens.aarav, "/api/notifications")).body.items.find(event => event.type === "response");
  assert.equal(old.actorRelation, "mother");
  assert.equal((await call(tokens.aarav, `/api/notifications/${encodeURIComponent(old.id)}/read`, {})).status, 200);
  api.store.respond("ananya", sent.id, { response: "later" });
  const current = (await call(tokens.aarav, "/api/notifications")).body.items.find(event => event.type === "response");
  assert.notEqual(current.id, old.id);
  assert.equal(current.createdAt, old.createdAt);
  assert.equal(current.actorRelation, "self");
  assert.equal(current.actorName, "Ananya Jain");
  assert.equal(current.read, false);
  assert.equal((await call(tokens.aarav, `/api/notifications/${encodeURIComponent(old.id)}/read`, {})).status, 404);
  assert.ok((await call(tokens.neeta, "/api/notifications")).body.items.some(event => event.id === current.id));
  assert.ok(!(await call(tokens.ananya, "/api/notifications")).body.items.some(event => event.type === "response"));
});

test("expiry during a streamed read-marking body prevents writes and expired sessions cannot fetch an individual interest", async t => {
  let now = Date.UTC(2026, 11, 19);
  const { api, base, call } = await start(t, { now: () => now });
  const signedIn = login(api.store, "ananya");
  const sent = api.store.send("aarav", input("security_expired_stream")).ping;
  let began;
  const arrived = new Promise(resolve => { began = resolve; });
  api.server.once("request", () => began());
  const done = new Promise((resolve, reject) => {
    const outgoing = request(`${base}/api/notifications/${encodeURIComponent(`interest:${sent.id}`)}/read`, {
      method: "POST", headers: { Authorization: `Bearer ${signedIn.token}`, "Content-Type": "application/json", "Content-Length": "2" },
    }, response => { response.resume(); response.once("end", () => resolve(response.statusCode)); });
    outgoing.once("error", reject);
    outgoing.write("{");
    arrived.then(() => { now = signedIn.expiresAt; outgoing.end("}"); }).catch(reject);
  });
  assert.equal(await done, 401);
  assert.equal(api.store.db.prepare("SELECT count(*) AS n FROM notification_reads").get().n, 0);
  assert.equal((await call(signedIn.token, `/api/pings/${sent.id}`)).status, 401);
  assert.equal((await call(signedIn.token, "/api/notifications")).status, 401);
});

test("schema-four upgrade retains immutable audiences and account-specific receipts across two restarts", () => {
  const root = resolve(tmpdir()), directory = mkdtempSync(join(root, "ishaan-notification-security-"));
  const dbPath = join(directory, "fixture.sqlite");
  let store = new IshaanStore({ dbPath, seed: true, allowDevAuth: true });
  try {
    const tokens = Object.fromEntries(["aarav", "ananya", "suresh", "neeta"].map(id => [id, login(store, id).token]));
    const sent = store.send("suresh", input("security_migrated_audience", "neeta")).ping;
    store.db.prepare("INSERT INTO ping_responses VALUES (?,?)").run(sent.id, JSON.stringify({ pingId: sent.id, actorId: "neeta", response: "later", createdAt: "2026-12-19T00:00:00.000Z" }));
    store.db.exec("DROP TABLE biodata_publications; DROP TABLE biodata_documents; DROP TABLE support_requests; DROP TABLE matchmaker_role_audit; DROP TABLE matchmaker_grants; DROP TABLE catalogue_decisions; DROP TABLE catalogue_submissions; DROP TABLE catalogue_reviewer_audit; DROP TABLE catalogue_reviewers; DROP TABLE parivaar_labels; DROP TABLE parivaar_entries; DROP TABLE ping_replies; DROP TABLE reply_threads; DROP TABLE notification_reads; PRAGMA user_version=4;");
    store.close();
    store = new IshaanStore({ dbPath, allowDevAuth: true });
    assert.equal(store.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
    store.decideGrant("aarav", "g1", { level: "full", status: "revoked" });
    const response = store.notifications.list(tokens.suresh).items[0];
    assert.equal(response.id, `response:${sent.id}:0`);
    assert.equal(response.actorRelation, "mother");
    store.notifications.markRead(tokens.suresh, response.id, {});
    store.close();
    store = new IshaanStore({ dbPath, allowDevAuth: true });
    assert.equal(store.notifications.list(tokens.suresh).unreadCount, 0);
    assert.equal(store.notifications.list(tokens.aarav).items.find(event => event.id === response.id).read, false);
    assert.deepEqual(store.db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(store.getPing("suresh", sent.id).ping.id, sent.id);
  } finally {
    store.close();
    assert.ok(resolve(directory).startsWith(join(root, "ishaan-notification-security-")));
    rmSync(directory, { recursive: true, force: true });
  }
});
