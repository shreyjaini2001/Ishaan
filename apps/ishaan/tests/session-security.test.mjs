import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "../src/api-client.mjs";
import { createConnectedSession, resolveDevelopmentEndpoint, profilePayload } from "../src/connected-session.mjs";

const json = (payload, status = 200) => new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const tokenA = "a".repeat(64), tokenB = "b".repeat(64);

test("session security: a late private read cannot return data after local session clearing", async () => {
  const pending = deferred();
  const client = createApiClient({ baseUrl: "http://127.0.0.1:8787", fetchImpl: async (url) => url.endsWith("/verify") ? json({ token: tokenA, account: { id: "account-a" } }) : pending.promise });
  await client.verifyOtp("fictional-challenge", "123456", "Fictional A");
  const read = client.listPings();
  client.clearSession();
  pending.resolve(json({ items: [{ id: "a-private-ping" }] }));
  await assert.rejects(read, { code: "authentication_superseded" });
  assert.equal(client.hasSession(), false);
});

test("session security: an old successful mutation cannot return into the next member session", async () => {
  const pending = deferred();
  let logins = 0;
  const requests = [];
  const client = createApiClient({ baseUrl: "http://127.0.0.1:8787", fetchImpl: async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith("/verify")) return json({ token: ++logins === 1 ? tokenA : tokenB });
    if (url.endsWith("/pings") && options.method === "POST") return pending.promise;
    return json({ account: { id: "account-b" } });
  } });
  await client.verifyOtp("a", "123456", "Fictional A");
  const mutation = client.sendPing({ requestId: "old-mutation", fromCandidateId: "a", toCandidateId: "target", recipientId: "target-account", templateId: "interest" });
  client.clearSession();
  await client.verifyOtp("b", "123456", "Fictional B");
  pending.resolve(json({ ping: { id: "a-private-result" } }));
  await assert.rejects(mutation, { code: "authentication_superseded" });
  assert.equal((await client.me()).account.id, "account-b");
  assert.equal(requests.at(-1).options.headers.Authorization, `Bearer ${tokenB}`);
});

test("session security: a stale unauthorized response never clears the newer member session", async () => {
  const pending = deferred();
  let logins = 0, reads = 0;
  const client = createApiClient({ baseUrl: "http://127.0.0.1:8787", fetchImpl: async (url) => {
    if (url.endsWith("/verify")) return json({ token: ++logins === 1 ? tokenA : tokenB });
    return ++reads === 1 ? pending.promise : json({ account: { id: "account-b" } });
  } });
  await client.verifyOtp("a", "123456", "Fictional A");
  const stale = client.me();
  client.clearSession();
  await client.verifyOtp("b", "123456", "Fictional B");
  pending.resolve(json({ error: { code: "authentication_required" } }, 401));
  await assert.rejects(stale, { code: "authentication_superseded" });
  assert.equal(client.hasSession(), true);
  assert.equal((await client.me()).account.id, "account-b");
});

test("session security: malformed error payloads do not become raw UI error text or objects", async () => {
  const client = createApiClient({ baseUrl: "http://127.0.0.1:8787", fetchImpl: async () => json({ error: { code: { internal: "private diagnostic" }, fields: ["contacts.phone", { internal: "private diagnostic" }, "<script>private diagnostic</script>"] } }, 400) });
  await assert.rejects(client.requestOtp("+19995550999"), error => {
    assert.equal(typeof error.code, "string");
    assert.ok(/^[a-z_]{1,64}$/.test(error.code));
    assert.ok(!error.message.includes("private diagnostic"));
    assert.ok(Array.isArray(error.fields));
    assert.ok(error.fields.every(field => typeof field === "string" && /^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$/.test(field)));
    return true;
  });
});

function mockWorkspace() {
  let authenticated = false;
  const profile = { id: "ISH-owned", name: "Fictional A", status: "active" };
  let me = { account: { id: "account-a", name: "Fictional A", candidateId: "ISH-owned" }, membership: "member", represented: [{ profile, relation: "self", level: "candidate", permissions: { edit: true, send: true, publish: true, approve: true } }], grants: [] };
  const client = {
    hasSession: () => authenticated,
    clearSession: () => { authenticated = false; },
    logout: async () => { authenticated = false; return {}; },
    health: async () => ({ mode: "local-development", authentication: "development-otp-no-sms" }),
    requestOtp: async () => ({ challengeId: "challenge-a", devCode: "123456", expiresAt: Date.now() + 300000 }),
    verifyOtp: async () => { authenticated = true; return { account: me.account }; },
    me: async () => me,
    listProfiles: async () => ({ items: [{ id: "ISH-visible", name: "Fictional B" }], total: 1 }),
    listSaved: async () => ({ items: [{ id: "ISH-bookmark" }] }),
    listPings: async () => ({ items: [{ id: "private-ping-a" }] }),
    listParivaars: async () => ({ items: [] }),
    getProfile: async id => ({ profile: { id, name: "Previously authorized detail" }, recipients: [] }),
    interestContext: async (id, source) => ({ fromCandidateId: source, toCandidateId: id, remaining: 3, canSend: true, sender: { id: "account-a" }, recipients: [{ id: "target-account", audience: [{ id: "account-a" }, { id: "target-account" }] }] }),
    sendPing: async () => ({ ping: { id: "new-private-ping" } }),
    setSaved: async () => ({}),
    updateProfile: async () => ({ profile }),
  };
  const session = createConnectedSession({ client });
  const signIn = async () => {
    await session.requestOtp("+19995550999");
    await session.verifyOtp("123456", "Fictional A");
    assert.equal(session.getSnapshot().phase, "ready");
  };
  return { client, session, signIn, setMe: value => { me = value; }, getMe: () => me };
}

test("session security: local connected endpoints reject remote services and embedded path credentials", () => {
  for (const value of ["https://example.com", "http://127.0.0.1.attacker.example:8787", "http://127.0.0.1:8787/api", "http://user:pass@localhost:8787", "http://localhost:8787?token=secret", "http://localhost:8787#secret", "file:///api"]) {
    assert.throws(() => resolveDevelopmentEndpoint(value));
  }
  assert.equal(resolveDevelopmentEndpoint("http://localhost:8787/"), "http://localhost:8787");
});

test("session security: profile payload strips ownership, authentication, photo and file data", () => {
  const payload = profilePayload({ name: "Fictional A", height: "165", marital: "never", contacts: [{ name: "Fictional Parent", relation: "mother", phone: "+19995550998", preferred: true, whatsapp: false, accountId: "privileged-account" }], phone: "+19995550999", email: "fictional@example.invalid", verified: true, status: "active", photos: ["private-photo"], biodata: { data: "private-document" }, accountId: "privileged-account", id: "spoofed-id", ownerId: "privileged-account", permissions: { approve: true }, __proto__: { malicious: true } });
  for (const key of ["phone", "email", "verified", "status", "photos", "biodata", "accountId", "id", "ownerId", "permissions", "malicious"]) assert.equal(Object.hasOwn(payload, key), false, key);
  assert.equal(payload.contacts[0].accountId, undefined);
  assert.equal(Object.prototype.malicious, undefined);
});

test("session security: logout wipes private state immediately and suppresses delayed profile results", async () => {
  const { client, session, signIn } = mockWorkspace();
  await signIn();
  const pendingRead = deferred(), pendingLogout = deferred();
  client.getProfile = () => pendingRead.promise;
  client.logout = () => pendingLogout.promise;
  const opening = session.openProfile("ISH-private");
  const leaving = session.logout();
  assert.equal(session.getSnapshot().phase, "signedOut");
  for (const key of ["profiles", "saved", "pings", "grants", "represented"]) assert.deepEqual(session.getSnapshot()[key], [], key);
  assert.equal(session.getSnapshot().account, null);
  pendingRead.resolve({ profile: { id: "old-private-data" }, recipients: [] });
  assert.equal(await opening, null);
  assert.equal(session.getSnapshot().detail, null);
  pendingLogout.reject(new Error("offline"));
  assert.equal(await leaving, false);
  assert.equal(session.getSnapshot().phase, "signedOut");
  assert.equal(session.getSnapshot().error.code, "logout_unconfirmed");
});

test("session security: a newer OTP request cancels an older health-check continuation before issuance", async () => {
  const { client, session } = mockWorkspace();
  const oldHealth = deferred();
  let healthCalls = 0;
  const requestedPhones = [];
  client.health = () => ++healthCalls === 1 ? oldHealth.promise : Promise.resolve({ mode: "local-development", authentication: "development-otp-no-sms" });
  client.requestOtp = async phone => { requestedPhones.push(phone); return { challengeId: `challenge-${requestedPhones.length}`, devCode: "123456" }; };
  const old = session.requestOtp("+19995550990");
  await Promise.resolve();
  await Promise.resolve();
  const current = await session.requestOtp("+19995550991");
  assert.equal(current.challengeId, "challenge-1");
  oldHealth.resolve({ mode: "local-development", authentication: "development-otp-no-sms" });
  assert.equal(await old, null);
  assert.deepEqual(requestedPhones, ["+19995550991"]);
  assert.equal(session.getSnapshot().challenge.challengeId, "challenge-1");
});

test("session security: refresh removes detail and preview after the last approved link is revoked", async () => {
  const { session, signIn, getMe, setMe } = mockWorkspace();
  await signIn();
  await session.openProfile("ISH-restricted");
  await session.openInterest("ISH-visible");
  setMe({ ...getMe(), account: { id: "account-a", name: "Fictional A", candidateId: null }, membership: "setup", represented: [], grants: [] });
  await session.refresh();
  assert.equal(session.getSnapshot().membership, "setup");
  assert.deepEqual(session.getSnapshot().profiles, []);
  assert.equal(session.getSnapshot().detail, null);
  assert.equal(session.getSnapshot().interest, null);
  assert.equal(session.getSnapshot().selectedCandidateId, "");
});

test("session security: fresh reduced permissions survive a later dashboard network failure", async () => {
  const { client, session, signIn, getMe, setMe } = mockWorkspace();
  await signIn();
  await session.openProfile("ISH-restricted");
  const old = getMe();
  setMe({ ...old, represented: [{ ...old.represented[0], level: "reader", permissions: { edit: false, send: false, publish: false, approve: false } }] });
  client.listSaved = async () => { throw Object.assign(new Error("network_error"), { code: "network_error" }); };
  await session.refresh();
  assert.equal(session.getSnapshot().represented[0].permissions.edit, false);
  assert.equal(session.getSnapshot().represented[0].permissions.send, false);
  assert.equal(session.getSnapshot().detail, null);
});

test("session security: a confirmed ping remains confirmed when its follow-up dashboard refresh fails", async () => {
  const { client, session, signIn } = mockWorkspace();
  await signIn();
  await session.openInterest("ISH-target");
  let sends = 0;
  client.sendPing = async () => { sends++; return { ping: { id: "confirmed-ping" }, remaining: 2 }; };
  client.listSaved = async () => { throw Object.assign(new Error("network_error"), { code: "network_error" }); };
  const result = await session.sendInterest({ recipientId: "target-account", templateId: "interest" });
  assert.equal(result.ping.id, "confirmed-ping");
  assert.equal(sends, 1);
  assert.equal(session.getSnapshot().interest, null);
  assert.equal(session.getSnapshot().error.code, "refresh_failed");
  assert.equal(await session.sendInterest({ recipientId: "target-account", templateId: "interest" }), null);
  assert.equal(sends, 1);
});

test("session security: a pending mutation cannot restore private caches after shared-device member change", async () => {
  const { client, session, signIn, getMe, setMe } = mockWorkspace();
  await signIn();
  await session.openInterest("ISH-target");
  const write = deferred();
  client.sendPing = () => write.promise;
  const pending = session.sendInterest({ recipientId: "target-account", templateId: "interest" });
  setMe({ ...getMe(), account: { id: "account-b", name: "Fictional B", candidateId: null }, membership: "setup", represented: [], grants: [] });
  // Historical inbox retrieval is valid even for setup-only members; this new
  // person's authenticated server response is empty, rather than A's fixture.
  client.listPings = async () => ({ items: [] });
  await session.requestOtp("+19995550991");
  await session.verifyOtp("123456", "Fictional B");
  write.resolve({ ping: { id: "a-private-mutation-result" }, remaining: 2 });
  assert.equal(await pending, null);
  assert.equal(session.getSnapshot().account.id, "account-b");
  assert.equal(session.getSnapshot().membership, "setup");
  assert.deepEqual(session.getSnapshot().pings, []);
  assert.equal(session.getSnapshot().interest, null);
  assert.equal(session.getSnapshot().error, null);
});
