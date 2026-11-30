import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { createIshaanServer } from "./http.mjs";
import { IshaanStore, DEMO_MEMBERS } from "./store.mjs";

const validProfile = (name = "Test Candidate") => ({
  name, dob: "1997-02-15", gender: "female", marital: "never", city: "Pune", education: "B.Arch", work: "employed", height: 165, status: "active",
  contacts: [{ name: "Test Parent", relation: "mother", phone: "+19995550999", whatsapp: false, preferred: true }],
});
const ping = (key, recipientId = "ananya") => ({ fromCandidateId: "ISH-1001", toCandidateId: "ISH-1002", recipientId, templateId: "interest", requestId: key });
const bad = (code) => (error) => error?.code === code;
function login(store, id) {
  const phone = DEMO_MEMBERS.find((a) => a.id === id)?.phone ?? id;
  const challenge = store.requestOtp({ phone });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional member" });
}

test("OTP is one-use, normalized phone identity is stable, and sessions expire/revoke", () => {
  let now = Date.UTC(2026, 10, 30);
  const store = new IshaanStore({ allowDevAuth: true, now: () => now });
  try {
    const request = store.requestOtp({ phone: "+1 (999) 555-0201" });
    const first = store.verifyOtp({ challengeId: request.challengeId, code: request.devCode, name: "Member" });
    assert.equal(store.authenticate(first.token), first.account.id);
    assert.throws(() => store.verifyOtp({ challengeId: request.challengeId, code: request.devCode, name: "Member" }), bad("invalid_or_expired_code"));
    const second = login(store, "+19995550201");
    assert.equal(first.account.id, second.account.id);
    store.logout(first.token);
    assert.throws(() => store.authenticate(first.token), bad("authentication_required"));
    now += 24 * 60 * 60 * 1000;
    assert.throws(() => store.authenticate(second.token), bad("authentication_required"));
  } finally { store.close(); }
});

test("failed OTP attempts persist, old challenges expire, request limits survive restarts", () => {
  const folder = mkdtempSync(join(tmpdir(), "ishaan-auth-")), dbPath = join(folder, "test.sqlite");
  let now = Date.UTC(2026, 10, 30), store = new IshaanStore({ dbPath, allowDevAuth: true, now: () => now });
  try {
    const challenge = store.requestOtp({ phone: "+19995550202" });
    for (let i = 0; i < 5; i++) assert.throws(() => store.verifyOtp({ challengeId: challenge.challengeId, code: "not-right", name: "Member" }), bad("invalid_or_expired_code"));
    assert.throws(() => store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Member" }), bad("invalid_or_expired_code"));
    const expiry = store.requestOtp({ phone: "+19995550203" });
    now += 5 * 60 * 1000;
    assert.throws(() => store.verifyOtp({ challengeId: expiry.challengeId, code: expiry.devCode, name: "Member" }), bad("invalid_or_expired_code"));
    for (let i = 0; i < 5; i++) store.requestOtp({ phone: "+19995550204" });
    store.close();
    store = new IshaanStore({ dbPath, allowDevAuth: true, now: () => now });
    assert.throws(() => store.requestOtp({ phone: "+1 (999) 555-0204" }), bad("rate_limited"));
  } finally { store.close(); rmSync(folder, { recursive: true, force: true }); }
});

test("profile creation allocates stable IDs transactionally and never publishes auth phone", () => {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  try {
    const account = login(store, "+19995550205").account;
    assert.throws(() => store.listProfiles(account.id), bad("candidate_or_approved_link_required"));
    const input = { ...validProfile(), eventId: { code: "00054", eventName: "Fictional event", year: "2020" } };
    const first = store.createProfile(account.id, input, "create-profile-1");
    const replay = store.createProfile(account.id, input, "create-profile-1");
    assert.equal(first.profile.id, "ISH-1008");
    assert.deepEqual(first, replay);
    assert.equal(first.profile.eventId.code, "00054");
    assert.ok(!JSON.stringify(store.listProfiles(account.id)).includes("+19995550205"));
    assert.throws(() => store.createProfile(account.id, { ...input, name: "Changed" }, "create-profile-1"), bad("idempotency_conflict"));
    assert.throws(() => store.createProfile(account.id, input, "create-profile-2"), bad("candidate_already_exists"));
    assert.throws(() => store.updateProfile(account.id, first.profile.id, { phone: "+19995550000" }), bad("unknown_fields"));
  } finally { store.close(); }
});

test("only candidate approves grants, reader cannot send, revoke blocks future actions", () => {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  try {
    const helper = login(store, "+19995550206").account.id;
    const request = store.requestManager(helper, "ISH-1001", { relation: "mama", level: "restricted" }).grant;
    assert.throws(() => store.decideGrant(helper, request.id, { status: "approved", level: "full" }), bad("permission"));
    assert.throws(() => store.send(helper, ping("helper-unapproved")), bad("permission"));
    store.decideGrant("aarav", request.id, { status: "approved", level: "restricted" });
    assert.throws(() => store.updateProfile(helper, "ISH-1001", { city: "Indore" }), bad("permission"));
    assert.throws(() => store.send("rekha", ping("reader-message")), bad("permission"));
    const sent = store.send(helper, ping("helper-approved"));
    assert.equal(sent.ping.senderId, helper);
    assert.equal(sent.ping.relation, "mama");
    store.decideGrant("aarav", request.id, { status: "revoked", level: "restricted" });
    assert.throws(() => store.send(helper, ping("helper-revoked")), bad("permission"));
    assert.equal(store.listPings(helper).items.length, 1);
  } finally { store.close(); }
});

test("candidate private and representative audiences remain separate", () => {
  const store = new IshaanStore({ seed: true });
  try {
    const direct = store.send("aarav", ping("private-ping-1")).ping;
    const family = store.send("suresh", ping("family-ping-1", "neeta")).ping;
    assert.equal(store.listPings("aarav").items.length, 2);
    assert.equal(store.listPings("ananya").items.length, 2);
    assert.deepEqual(store.listPings("suresh").items.map((p) => p.id), [family.id]);
    assert.deepEqual(store.listPings("neeta").items.map((p) => p.id), [family.id]);
    assert.equal(store.listPings("rekha").items.length, 0);
    assert.throws(() => store.respond("neeta", direct.id, { response: "interested" }), bad("not_found"));
    store.respond("ananya", family.id, { response: "declined" });
    assert.throws(() => store.send("aarav", ping("blocked-ping-1")), bad("closed"));
  } finally { store.close(); }
});

test("shared pair quota and idempotency persist across two database connections", () => {
  const folder = mkdtempSync(join(tmpdir(), "ishaan-quota-")), dbPath = join(folder, "test.sqlite");
  const a = new IshaanStore({ dbPath, seed: true }), b = new IshaanStore({ dbPath });
  try {
    const first = a.send("aarav", ping("retry-shared-key"));
    assert.deepEqual(b.send("aarav", ping("retry-shared-key")), first);
    assert.throws(() => b.send("aarav", { ...ping("retry-shared-key"), templateId: "call" }), bad("idempotency_conflict"));
    b.send("suresh", ping("second-side-ping", "neeta"));
    a.send("aarav", ping("third-side-ping"));
    assert.throws(() => b.send("suresh", ping("fourth-side-ping")), bad("quota"));
    const reverse = b.send("ananya", { fromCandidateId: "ISH-1002", toCandidateId: "ISH-1001", recipientId: "suresh", templateId: "interest", requestId: "reverse-side-ping" });
    assert.equal(reverse.remaining, 2);
    assert.equal(a.db.prepare("SELECT used FROM pair_quotas WHERE from_candidate_id='ISH-1001'").get().used, 3);
  } finally { a.close(); b.close(); rmSync(folder, { recursive: true, force: true }); }
});

test("independent worker connections cannot race past the shared quota", async () => {
  const folder = mkdtempSync(join(tmpdir(), "ishaan-workers-")), dbPath = join(folder, "test.sqlite");
  const seed = new IshaanStore({ dbPath, seed: true });
  seed.close();
  const runWorker = (actorId) => new Promise((resolve, reject) => {
    const worker = new Worker(`
      const { parentPort, workerData } = require('node:worker_threads');
      import(workerData.moduleUrl).then(({IshaanStore}) => {
        const store = new IshaanStore({dbPath:workerData.dbPath});
        const results=[];
        try {
          for(let i=0;i<8;i++) {
            try {
              store.send(workerData.actorId,{fromCandidateId:'ISH-1001',toCandidateId:'ISH-1002',recipientId:'ananya',templateId:'interest',requestId:workerData.actorId+'-worker-'+i});
              results.push('accepted');
            } catch(error) { results.push(error.code ?? error.message); }
          }
        } finally {store.close();}
        parentPort.postMessage(results);
      }).catch(error=>{throw error;});
    `, { eval: true, workerData: { actorId, dbPath, moduleUrl: new URL("./store.mjs", import.meta.url).href } });
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", (code) => { if (code !== 0) reject(new Error(`Worker exited with ${code}`)); });
  });
  try {
    const results = (await Promise.all([runWorker("aarav"), runWorker("suresh")])).flat();
    assert.equal(results.filter((r) => r === "accepted").length, 3);
    assert.equal(results.filter((r) => r === "quota").length, 13);
    const verify = new IshaanStore({ dbPath });
    assert.equal(verify.listPings("aarav").items.length, 3);
    verify.close();
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("HTTP requests enforce authenticated actors and simultaneous shared limits", async () => {
  const api = createIshaanServer({ allowDevAuth: true, seed: true });
  const base = await api.listen(0);
  const request = async (path, { method = "GET", body, token, headers = {} } = {}) => {
    const response = await fetch(base + path, { method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, data: await response.json() };
  };
  const auth = async (phone) => {
    const challenge = (await request("/api/dev/otp/request", { method: "POST", body: { phone } })).data;
    return (await request("/api/dev/otp/verify", { method: "POST", body: { challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional member" } })).data.token;
  };
  try {
    assert.equal((await request("/api/profiles")).status, 401);
    const [candidate, parent] = await Promise.all([auth(DEMO_MEMBERS[0].phone), auth(DEMO_MEMBERS[7].phone)]);
    assert.equal((await request("/api/pings", { method: "POST", token: parent, body: { ...ping("spoof-actor-id"), senderId: "aarav" } })).status, 400);
    const calls = await Promise.all(Array.from({ length: 12 }, (_, i) => request("/api/pings", { method: "POST", token: i % 2 ? parent : candidate, body: ping(`concurrent-ping-${i}`) })));
    assert.equal(calls.filter((r) => r.status === 201).length, 3);
    assert.equal(calls.filter((r) => r.status === 409 && r.data.error.code === "quota").length, 9);
    const all = await request("/api/profiles", { token: candidate });
    assert.equal(all.status, 200);
    for (const member of DEMO_MEMBERS) assert.ok(!JSON.stringify(all.data).includes(member.phone));
    assert.equal((await request("/api/me", { token: candidate, headers: { Origin: "https://attacker.example" } })).status, 403);
    assert.equal((await request("/api/auth/logout", { method: "POST", token: candidate, body: {} })).status, 200);
    assert.equal((await request("/api/me", { token: candidate })).status, 401);
  } finally { await api.close(); }
});
