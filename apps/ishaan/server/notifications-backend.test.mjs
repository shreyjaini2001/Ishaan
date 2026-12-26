import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import { IshaanStore, SCHEMA_VERSION } from "./store.mjs";
import { createIshaanServer } from "./http.mjs";

const bad = (code) => error => error?.code === code;
const ping = (requestId, recipientId = "ananya") => ({ fromCandidateId: "ISH-1001", toCandidateId: "ISH-1002", recipientId, templateId: "interest", requestId });
const phones = { aarav: "+19995550101", ananya: "+19995550102", kavya: "+19995550103", suresh: "+19995550108", rekha: "+19995550109", neeta: "+19995550110" };
function login(store, member) {
  const challenge = store.requestOtp({ phone: phones[member] ?? member });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional notification member" });
}

test("private incoming interests and response counts use only the historical audience", () => {
  const store = new IshaanStore({ seed: true, allowDevAuth: true });
  try {
    const sessions = Object.fromEntries(Object.keys(phones).map(name => [name, login(store, name).token]));
    const direct = store.send("aarav", ping("notifications_private"));
    for (const member of ["aarav", "suresh", "rekha", "neeta", "kavya"]) {
      const result = store.notifications.list(sessions[member]);
      assert.equal(result.total, 0, member);
      assert.equal(result.unreadCount, 0, member);
      assert.throws(() => store.notifications.markRead(sessions[member], `interest:${direct.ping.id}`, {}), bad("not_found"));
    }
    const received = store.notifications.list(sessions.ananya);
    assert.equal(received.total, 1);
    assert.equal(received.unreadCount, 1);
    assert.deepEqual(received.items[0], {
      id: `interest:${direct.ping.id}`, type: "interest", pingId: direct.ping.id,
      fromCandidateId: "ISH-1001", toCandidateId: "ISH-1002",
      fromCandidateName: "Aarav Jain", toCandidateName: "Ananya Jain",
      actorName: "Aarav Jain", actorRelation: "self", actorRelationDetails: "", actorCandidateName: "Aarav Jain",
      createdAt: direct.ping.createdAt, read: false,
    });
    store.respond("ananya", direct.ping.id, { response: "interested" });
    const updated = store.notifications.list(sessions.aarav);
    assert.equal(updated.total, 1);
    assert.equal(updated.items[0].type, "response");
    assert.equal(updated.items[0].actorName, "Ananya Jain");
    assert.equal(updated.items[0].actorRelation, "self");
    assert.equal(store.notifications.list(sessions.ananya).total, 1, "responder receives no notification about their own response");
    assert.equal(store.notifications.list(sessions.suresh).total, 0);
  } finally { store.close(); }
});

test("representative activity stays inside its audience and preserves historical role labels after revocation", () => {
  const store = new IshaanStore({ seed: true, allowDevAuth: true });
  try {
    const tokens = Object.fromEntries(["aarav", "ananya", "suresh", "neeta", "rekha"].map(name => [name, login(store, name).token]));
    const sent = store.send("suresh", ping("notifications_parent", "neeta"));
    for (const member of ["aarav", "ananya", "neeta"]) assert.equal(store.notifications.list(tokens[member]).total, 1, member);
    assert.equal(store.notifications.list(tokens.suresh).total, 0);
    assert.equal(store.notifications.list(tokens.rekha).total, 0);
    const parentActivity = store.notifications.list(tokens.aarav).items[0];
    assert.equal(parentActivity.actorName, "Suresh Jain");
    assert.equal(parentActivity.actorRelation, "father");
    assert.equal(parentActivity.actorCandidateName, "Aarav Jain");
    store.respond("neeta", sent.ping.id, { response: "later" });
    store.decideGrant("ananya", "g3", { level: "full", status: "revoked" });
    store.requestManager("neeta", "ISH-1002", { relation: "mausi", level: "full" });
    store.decideGrant("ananya", "g3", { level: "full", status: "approved" });
    const response = store.notifications.list(tokens.aarav).items.find(item => item.type === "response");
    assert.equal(response.actorName, "Neeta Jain");
    assert.equal(response.actorRelation, "mother", "must not relabel historical response from the new grant");
    store.decideGrant("aarav", "g1", { level: "full", status: "revoked" });
    assert.equal(store.me("suresh").membership, "setup");
    const historical = store.notifications.list(tokens.suresh);
    assert.equal(historical.total, 1);
    assert.equal(historical.items[0].type, "response");
    store.notifications.markRead(tokens.suresh, historical.items[0].id, {});
    assert.equal(store.notifications.list(tokens.suresh).unreadCount, 0);
    store.respond("ananya", sent.ping.id, { response: "later" });
    const candidateResponse = store.notifications.list(tokens.aarav).items.find(item => item.type === "response");
    assert.notEqual(candidateResponse.id, response.id, "a different authorized responder is a distinct event");
    assert.equal(candidateResponse.actorName, "Ananya Jain");
    assert.equal(candidateResponse.actorRelation, "self");
    assert.equal(candidateResponse.actorCandidateName, "Ananya Jain");
  } finally { store.close(); }
});

test("read receipts are private and repeated reads and responses are idempotent; changed responses become unread", () => {
  const store = new IshaanStore({ seed: true, allowDevAuth: true, now: () => Date.UTC(2026, 11, 19, 12) });
  try {
    const aarav = login(store, "aarav").token, ananya = login(store, "ananya").token;
    const sent = store.send("aarav", ping("notification_revisions"));
    const interest = store.notifications.list(ananya).items[0];
    store.notifications.markRead(ananya, interest.id, {});
    store.notifications.markRead(ananya, interest.id, {});
    assert.equal(store.notifications.list(ananya).unreadCount, 0);
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM notification_reads").get().n, 1);
    store.respond("ananya", sent.ping.id, { response: "later" });
    const first = store.notifications.list(aarav).items[0];
    store.notifications.markRead(aarav, first.id, {});
    store.respond("ananya", sent.ping.id, { response: "later" });
    assert.equal(store.notifications.list(aarav).items[0].id, first.id);
    assert.equal(store.notifications.list(aarav).unreadCount, 0);
    store.respond("ananya", sent.ping.id, { response: "interested" });
    const next = store.notifications.list(aarav).items[0];
    assert.notEqual(next.id, first.id);
    assert.equal(next.createdAt, first.createdAt, "revision, not wall-clock timing, distinguishes response changes");
    assert.equal(next.read, false);
    assert.equal(store.notifications.list(aarav).total, 1);
    assert.throws(() => store.notifications.markRead(aarav, first.id, {}), bad("not_found"));
    assert.equal(store.notifications.list(ananya).unreadCount, 0);
  } finally { store.close(); }
});

test("pagination and totals exclude inaccessible activity before limiting and reject non-integer inputs", () => {
  const store = new IshaanStore({ seed: true, allowDevAuth: true });
  try {
    const ananya = login(store, "ananya").token, kavya = login(store, "kavya").token;
    for (let n = 0; n < 3; n++) store.send("aarav", ping(`notification_page_${n}`));
    const first = store.notifications.list(ananya, { limit: "1", offset: "0" });
    store.notifications.markRead(ananya, first.items[0].id, {});
    const second = store.notifications.list(ananya, { limit: 1, offset: 1 });
    assert.equal(second.items.length, 1);
    assert.notEqual(first.items[0].id, second.items[0].id);
    assert.equal(second.total, 3);
    assert.equal(second.unreadCount, 2);
    assert.equal(store.notifications.list(ananya, { offset: 100 }).unreadCount, 2);
    assert.deepEqual(store.notifications.list(kavya, { limit: 1 }), { items: [], total: 0, unreadCount: 0, limit: 1, offset: 0 });
    for (const query of [{ limit: true }, { limit: "1.0" }, { limit: "1e1" }, { limit: "" }, { limit: 101 }, { offset: -1 }, { offset: [] }, { offset: " 1" }, { offset: 100001 }]) assert.throws(() => store.notifications.list(ananya, query), bad("validation"));
    assert.throws(() => store.notifications.list(ananya, { accountId: "aarav" }), bad("unknown_fields"));
    assert.throws(() => store.notifications.markRead(ananya, first.items[0].id, { accountId: "aarav" }), bad("unknown_fields"));
  } finally { store.close(); }
});

test("schema four migration preserves old interests and response attribution, and read status survives restart", () => {
  const directory = mkdtempSync(join(tmpdir(), "ishaan-notifications-")), dbPath = join(directory, "test.sqlite");
  let store = new IshaanStore({ dbPath, seed: true, allowDevAuth: true });
  try {
    const aarav = login(store, "aarav").token, ananya = login(store, "ananya").token;
    const sent = store.send("aarav", ping("notification_migrate"));
    store.db.prepare("INSERT INTO ping_responses VALUES (?,?)").run(sent.ping.id, JSON.stringify({ pingId: sent.ping.id, actorId: "ananya", response: "later", createdAt: "2026-12-19T00:00:00.000Z" }));
    store.db.exec("DROP TABLE biodata_publications; DROP TABLE biodata_documents; DROP TABLE support_requests; DROP TABLE matchmaker_role_audit; DROP TABLE matchmaker_grants; DROP TABLE catalogue_decisions; DROP TABLE catalogue_submissions; DROP TABLE catalogue_reviewer_audit; DROP TABLE catalogue_reviewers; DROP TABLE parivaar_labels; DROP TABLE parivaar_entries; DROP TABLE ping_replies; DROP TABLE reply_threads; DROP TABLE notification_reads; PRAGMA user_version=4;");
    store.close();
    store = new IshaanStore({ dbPath, allowDevAuth: true });
    assert.equal(store.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
    const response = store.notifications.list(aarav).items[0];
    assert.equal(response.id, `response:${sent.ping.id}:0`);
    assert.equal(response.actorRelation, "self");
    assert.equal(response.actorName, "Ananya Jain");
    const interest = store.notifications.list(ananya).items[0];
    store.notifications.markRead(ananya, interest.id, {});
    store.close();
    store = new IshaanStore({ dbPath, allowDevAuth: true });
    assert.equal(store.notifications.list(ananya).items[0].read, true);
    assert.equal(store.notifications.list(aarav).items[0].read, false);
    assert.equal(store.db.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("HTTP notification endpoints reject overrides, duplicate pagination, unknown events and expired sessions", async t => {
  const api = createIshaanServer({ seed: true, allowDevAuth: true }), base = await api.listen(0);
  t.after(() => api.close());
  const aarav = login(api.store, "aarav").token, ananya = login(api.store, "ananya").token;
  const sent = api.store.send("aarav", ping("notification_http"));
  const call = async (token, path, body) => {
    const result = await fetch(base + path, { method: body === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    assert.equal(result.headers.get("cache-control"), "no-store");
    return { status: result.status, body: await result.json() };
  };
  const event = `interest:${sent.ping.id}`, path = `/api/notifications/${encodeURIComponent(event)}/read`;
  assert.equal((await call(ananya, "/api/notifications?limit=1&limit=2")).status, 400);
  assert.equal((await call(ananya, "/api/notifications?accountId=aarav")).status, 400);
  assert.equal((await call(ananya, path, { read: true })).status, 400);
  assert.equal((await call(ananya, path + "?accountId=aarav", {})).status, 400);
  assert.equal((await call(aarav, path, {})).status, 404);
  assert.equal((await call(login(api.store, "suresh").token, `/api/pings/${sent.ping.id}`)).status, 404);
  assert.equal((await call(ananya, "/api/pings/unknown")).status, 404);
  assert.equal((await call(ananya, `/api/pings/${sent.ping.id}?accountId=suresh`)).status, 400);
  assert.equal((await call(ananya, `/api/pings/${sent.ping.id}`)).body.ping.id, sent.ping.id);
  api.store.respond("ananya", sent.ping.id, { response: "later" });
  assert.equal((await call(aarav, `/api/pings/${sent.ping.id}`)).body.ping.response.response, "later");
  assert.equal((await call(ananya, "/api/notifications/interest:unknown/read", {})).status, 404);
  assert.equal((await call(ananya, path, {})).status, 200);
  assert.equal((await call(ananya, "/api/notifications")).body.unreadCount, 0);
  api.store.logout(ananya);
  assert.equal((await call(ananya, "/api/notifications")).status, 401);
  assert.equal((await call(ananya, path, {})).status, 401);
});

test("logout while a mark-read body is streaming cannot create a read receipt", async t => {
  const api = createIshaanServer({ seed: true, allowDevAuth: true }), base = await api.listen(0);
  t.after(() => api.close());
  const ananya = login(api.store, "ananya").token;
  const sent = api.store.send("aarav", ping("notification_stream"));
  let resolveStarted;
  const started = new Promise(resolve => { resolveStarted = resolve; });
  api.server.once("request", () => resolveStarted());
  const finished = new Promise((resolve, reject) => {
    const outgoing = request(`${base}/api/notifications/${encodeURIComponent(`interest:${sent.ping.id}`)}/read`, { method: "POST", headers: { Authorization: `Bearer ${ananya}`, "Content-Type": "application/json", "Content-Length": "2" } }, incoming => {
      incoming.resume(); incoming.once("end", () => resolve(incoming.statusCode));
    });
    outgoing.once("error", reject);
    outgoing.write("{");
    started.then(() => { api.store.logout(ananya); outgoing.end("}"); }).catch(reject);
  });
  assert.equal(await finished, 401);
  assert.equal(api.store.db.prepare("SELECT count(*) AS n FROM notification_reads").get().n, 0);
});
