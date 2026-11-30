import test from "node:test";
import assert from "node:assert/strict";
import { profileInput, normalizePhone } from "./validation.mjs";
import { createIshaanServer } from "./http.mjs";
import { request as httpRequest } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

async function fixture(t, options = {}) {
  const api = createIshaanServer({ allowDevAuth: true, seed: true, ...options });
  const url = await api.listen(0);
  t.after(() => api.close());
  const call = (method, path, { token, body, raw, headers = {} } = {}) => new Promise((resolve, reject) => {
    const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const request = httpRequest(new URL(path, url), {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(payload === undefined ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }),
        ...headers,
      },
    }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({ status: response.statusCode, body: text ? JSON.parse(text) : null, headers: response.headers });
      });
    });
    request.on("error", reject);
    request.end(payload);
  });
  const login = async (suffix = "01", name = "Fictional Member") => {
    const challenge = await call("POST", "/api/dev/otp/request", { body: { phone: `+199955501${suffix}` } });
    assert.equal(challenge.status, 200);
    const result = await call("POST", "/api/dev/otp/verify", { body: { challengeId: challenge.body.challengeId, code: challenge.body.devCode, name } });
    assert.equal(result.status, 200);
    return result.body;
  };
  return { ...api, call, login };
}

const pingInput = (requestId, changes = {}) => ({ fromCandidateId: "ISH-1001", toCandidateId: "ISH-1002", recipientId: "ananya", templateId: "interest", requestId, ...changes });

const validProfile = (patch = {}) => ({
  name: "Fictional Candidate",
  dob: "1995-01-01",
  gender: "female",
  marital: "divorced",
  city: "Pune",
  education: "Graduate",
  work: "employed",
  contacts: [{ name: "Fictional Contact", relation: "mother", phone: "+919000000111", whatsapp: true, preferred: true }],
  ...patch,
});

test("security: profile fields cannot mass-assign identity, ownership or permissions", () => {
  for (const key of ["id", "ownerId", "accountId", "candidateId", "email", "phone", "verified", "emailVerified", "kind", "grants", "photos", "biodata"]) {
    assert.throws(() => profileInput(validProfile({ [key]: "attacker-controlled" })), error => error.status === 400 && error.code === "unknown_fields", key);
  }
  assert.throws(() => profileInput(validProfile({ contacts: [{ ...validProfile().contacts[0], accountId: "other-account" }] })), error => error.status === 400);
});

test("security: withholding child information removes stale details and does not claim zero children", () => {
  for (const status of ["unknown", "notDisclosed", ""]) {
    const result = profileInput(validProfile({ children: { status, count: null, details: "Previous private detail" } }));
    assert.equal(result.children.count, null);
    assert.equal(result.children.details, "");
  }
  const result = profileInput(validProfile({ children: { status: "none", count: 0, details: "Previous private detail" } }));
  assert.equal(result.children.count, 0);
  assert.equal(result.children.details, "");
});

test("security: phone normalization rejects URL schemes, query parameters and control characters", () => {
  for (const value of ["javascript:1234567890", "+919000000111?text=Hello", "+919000000111;ext=2", "+919000000111\nInjected:yes", "+00000000000", { phone: "+919000000111" }]) {
    assert.throws(() => normalizePhone(value), error => error.status === 400);
  }
  assert.equal(normalizePhone("+91 (90000) 00111"), "+919000000111");
});

test("security HTTP: defaults disable verification and reject unauthenticated access", async (t) => {
  const { call } = await fixture(t, { allowDevAuth: false });
  assert.equal((await call("POST", "/api/dev/otp/request", { body: { phone: "+19995550101" } })).status, 404);
  for (const path of ["/api/me", "/api/profiles", "/api/pings", "/api/grants", "/api/state"]) {
    assert.equal((await call("GET", path)).status, 401, path);
    assert.equal((await call("GET", path, { token: "0".repeat(64) })).status, 401, path);
  }
});

test("security HTTP: loopback Host, exact CORS origins, body limits and no-store policy", async (t) => {
  const { call } = await fixture(t);
  assert.equal((await call("GET", "/api/health", { headers: { Host: "attacker.example" } })).status, 403);
  for (const origin of ["https://attacker.example", "null", "http://localhost:3717.attacker.example", "http://localhost:9999"]) {
    const result = await call("POST", "/api/dev/otp/request", { headers: { Origin: origin }, body: { phone: "+19995550101" } });
    assert.equal(result.status, 403, origin);
    assert.equal(result.headers["access-control-allow-origin"], undefined);
  }
  const allowed = await call("OPTIONS", "/api/profiles", { headers: { Origin: "http://localhost:3717" } });
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers["access-control-allow-origin"], "http://localhost:3717");
  assert.equal(allowed.headers["access-control-allow-credentials"], undefined);
  assert.equal((await call("POST", "/api/dev/otp/request", { raw: "{}", headers: { "Content-Type": "text/plain" } })).status, 415);
  for (const raw of ["null", "[]", "{"]) assert.equal((await call("POST", "/api/dev/otp/request", { raw })).status, 400);
  assert.equal((await call("POST", "/api/dev/otp/request", { body: { phone: "+19995550101", padding: "x".repeat(65536) } })).status, 413);
  const health = await call("GET", "/api/health");
  assert.equal(health.headers["cache-control"], "no-store");
  assert.equal(health.headers["x-content-type-options"], "nosniff");
});

test("security HTTP: OTP reuse, expiry, replacement and brute-force lockout", async (t) => {
  let now = Date.UTC(2026, 0, 1);
  const { call } = await fixture(t, { now: () => now });
  const request = async (phone) => (await call("POST", "/api/dev/otp/request", { body: { phone } })).body;
  const verify = (challenge, code = challenge.devCode) => call("POST", "/api/dev/otp/verify", { body: { challengeId: challenge.challengeId, code, name: "Fictional member" } });
  const once = await request("+19995550101");
  assert.equal((await verify(once)).status, 200);
  assert.equal((await verify(once)).status, 401);
  const brute = await request("+19995550102");
  for (let i = 0; i < 5; i++) assert.equal((await verify(brute, "wrong-code")).status, 401);
  assert.equal((await verify(brute)).status, 401);
  const old = await request("+19995550103"), current = await request("+19995550103");
  assert.equal((await verify(old)).status, 401);
  assert.equal((await verify(current)).status, 200);
  const expired = await request("+19995550104");
  now += 5 * 60 * 1000;
  assert.equal((await verify(expired)).status, 401);
});

test("security HTTP: sessions are hashed, expire, revoke and do not relabel existing actors", async (t) => {
  let now = Date.UTC(2026, 0, 1);
  const { call, login, store } = await fixture(t, { now: () => now });
  const session = await login("01", "Impersonated Name");
  assert.equal(session.account.id, "aarav");
  assert.notEqual(session.account.name, "Impersonated Name");
  const row = store.db.prepare("SELECT token_hash FROM sessions").get();
  assert.notEqual(row.token_hash, session.token);
  assert.equal(row.token_hash, createHash("sha256").update(session.token).digest("hex"));
  assert.equal((await call("GET", "/api/me", { token: session.token })).status, 200);
  assert.equal((await call("POST", "/api/auth/logout", { token: session.token, body: {} })).status, 200);
  assert.equal((await call("GET", "/api/me", { token: session.token })).status, 401);
  const second = await login();
  now += 24 * 60 * 60 * 1000;
  assert.equal((await call("GET", "/api/me", { token: second.token })).status, 401);
});

test("security HTTP: public profiles and recipient lists omit verification contacts and tokens", async (t) => {
  const { call, login } = await fixture(t);
  const { token } = await login();
  for (const path of ["/api/me", "/api/profiles", "/api/profiles/ISH-1002", "/api/grants", "/api/pings"]) {
    const result = await call("GET", path, { token });
    assert.equal(result.status, 200);
    const serialized = JSON.stringify(result.body);
    assert.ok(!serialized.includes("+199955501"), path);
    assert.ok(!serialized.includes(token), path);
    assert.ok(!serialized.includes("token_hash"), path);
    assert.ok(!serialized.includes("code_hash"), path);
  }
});

test("security HTTP: session-derived actor and candidate-controlled grants defeat impersonation", async (t) => {
  const { call, login } = await fixture(t);
  const stranger = await login("90"), owner = await login("01"), unrelated = await login("03");
  assert.equal((await call("GET", "/api/profiles", { token: stranger.token })).status, 403);
  const requested = await call("POST", "/api/profiles/ISH-1001/manager-requests", { token: stranger.token, body: { relation: "father", level: "full" } });
  assert.equal(requested.status, 201);
  const grantId = requested.body.grant.id;
  for (const token of [stranger.token, unrelated.token]) {
    assert.equal((await call("POST", `/api/grants/${grantId}/decision`, { token, body: { status: "approved", level: "full" } })).status, 403);
  }
  assert.equal((await call("POST", "/api/pings", { token: stranger.token, body: pingInput("pending-denied") })).status, 403);
  assert.equal((await call("POST", `/api/grants/${grantId}/decision`, { token: owner.token, body: { status: "approved", level: "full" } })).status, 200);
  for (const spoof of [{ senderId: "aarav" }, { actorId: "aarav" }, { senderName: "Aarav Jain" }, { audience: ["kavya"] }, { relation: "self" }]) {
    assert.equal((await call("POST", "/api/pings", { token: stranger.token, body: pingInput("spoof-denied", spoof) })).status, 400);
  }
  assert.equal((await call("PATCH", "/api/profiles/ISH-1001", { token: stranger.token, body: { phone: "+19995550190" } })).status, 400);
  assert.equal((await call("PATCH", "/api/profiles/ISH-1001", { token: stranger.token, body: { status: "closed" } })).status, 403);
  const sent = await call("POST", "/api/pings", { token: stranger.token, body: pingInput("honest-parent") });
  assert.equal(sent.status, 201);
  assert.equal(sent.body.ping.senderId, stranger.account.id);
  assert.equal(sent.body.ping.relation, "father");
  assert.equal((await call("POST", `/api/grants/${grantId}/decision`, { token: owner.token, body: { status: "revoked", level: "full" } })).status, 200);
  assert.equal((await call("POST", "/api/pings", { token: stranger.token, body: pingInput("honest-parent") })).status, 403);
});

test("security HTTP: candidate-private pings exclude managers on both sides", async (t) => {
  const { call, login } = await fixture(t);
  const sessions = {};
  for (const [name, suffix] of Object.entries({ aarav: "01", ananya: "02", kavya: "03", suresh: "08", rekha: "09", neeta: "10" })) sessions[name] = await login(suffix);
  const privatePing = await call("POST", "/api/pings", { token: sessions.aarav.token, body: pingInput("private-interest") });
  assert.equal(privatePing.status, 201);
  for (const [name, session] of Object.entries(sessions)) {
    const inbox = await call("GET", "/api/pings", { token: session.token });
    assert.equal(inbox.body.items.length, ["aarav", "ananya"].includes(name) ? 1 : 0, name);
  }
  const familyPing = await call("POST", "/api/pings", { token: sessions.suresh.token, body: pingInput("family-interest", { recipientId: "neeta" }) });
  assert.equal(familyPing.status, 201);
  assert.equal(familyPing.body.ping.senderId, "suresh");
  assert.equal(familyPing.body.ping.relation, "father");
  for (const [name, count] of Object.entries({ aarav: 2, ananya: 2, kavya: 0, suresh: 1, rekha: 0, neeta: 1 })) {
    assert.equal((await call("GET", "/api/pings", { token: sessions[name].token })).body.items.length, count, name);
  }
  assert.equal((await call("POST", `/api/pings/${privatePing.body.ping.id}/response`, { token: sessions.neeta.token, body: { response: "declined" } })).status, 404);
  assert.equal((await call("POST", "/api/pings", { token: sessions.rekha.token, body: pingInput("reader-denied") })).status, 403);
});

test("security HTTP: concurrent representative pings share three atomic slots; retries do not consume more", async (t) => {
  const { call, login } = await fixture(t);
  const owner = await login("01"), manager = await login("08"), other = await login("02");
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => call("POST", "/api/pings", { token: i % 2 ? owner.token : manager.token, body: pingInput(`concurrent-${i}`) })));
  assert.equal(results.filter((result) => result.status === 201).length, 3);
  assert.equal(results.filter((result) => result.status === 409 && result.body.error.code === "quota").length, 9);
  const successfulIndex = results.findIndex((result) => result.status === 201);
  const token = successfulIndex % 2 ? owner.token : manager.token;
  const original = results[successfulIndex];
  const retry = await call("POST", "/api/pings", { token, body: pingInput(`concurrent-${successfulIndex}`) });
  assert.equal(retry.status, 201);
  assert.equal(retry.body.ping.id, original.body.ping.id);
  const conflict = await call("POST", "/api/pings", { token, body: pingInput(`concurrent-${successfulIndex}`, { templateId: "call" }) });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, "idempotency_conflict");
  const opposite = await call("POST", "/api/pings", { token: other.token, body: pingInput("opposite-direction", { fromCandidateId: "ISH-1002", toCandidateId: "ISH-1001", recipientId: "aarav" }) });
  assert.equal(opposite.status, 201);
});

test("security HTTP: per-phone OTP limits and failed-attempt counters persist after database reopen", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "ishaan-security-"));
  const dbPath = join(directory, "test.sqlite");
  // Separate fixture lifecycles deliberately reopen the same durable database.
  const closeCallbacks = [], isolated = { after: (fn) => closeCallbacks.push(fn) };
  t.after(async () => {
    while (closeCallbacks.length) await closeCallbacks.pop()();
    assert.equal(join(directory, ".."), tmpdir());
    rmSync(directory, { recursive: true, force: true });
  });
  const first = await fixture(isolated, { dbPath });
  const phone = "+19995550190";
  let challenge;
  for (let i = 0; i < 5; i++) {
    const result = await first.call("POST", "/api/dev/otp/request", { body: { phone } });
    assert.equal(result.status, 200);
    challenge = result.body;
  }
  for (let i = 0; i < 5; i++) assert.equal((await first.call("POST", "/api/dev/otp/verify", { body: { challengeId: challenge.challengeId, code: "wrong-code", name: "Fictional Member" } })).status, 401);
  await closeCallbacks.pop()();
  const second = await fixture(isolated, { dbPath });
  assert.equal((await second.call("POST", "/api/dev/otp/request", { body: { phone: "+1 (999) 555-0190" } })).status, 429);
  assert.equal((await second.call("POST", "/api/dev/otp/verify", { body: { challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional Member" } })).status, 401);
});

test("security: unsafe production and non-loopback configuration fails closed", () => {
  assert.throws(() => createIshaanServer({ allowedOrigins: ["https://public.example"] }), /loopback/);
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    assert.throws(() => createIshaanServer({ allowDevAuth: true }), /not enabled for production/);
    assert.throws(() => createIshaanServer({ allowDevAuth: false }), /not enabled for production/);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test("security HTTP: recipient impersonation does not spend quota and decline closes both directions", async (t) => {
  const { call, login } = await fixture(t);
  const sender = await login("01"), recipient = await login("02"), unrelated = await login("03");
  const forged = await call("POST", "/api/pings", { token: sender.token, body: pingInput("forged-recipient", { recipientId: "kavya" }) });
  assert.equal(forged.status, 403);
  const valid = await call("POST", "/api/pings", { token: sender.token, body: pingInput("correct-recipient") });
  assert.equal(valid.status, 201);
  assert.equal(valid.body.remaining, 2);
  assert.equal((await call("POST", `/api/pings/${valid.body.ping.id}/response`, { token: unrelated.token, body: { response: "declined" } })).status, 404);
  assert.equal((await call("POST", `/api/pings/${valid.body.ping.id}/response`, { token: recipient.token, body: { response: "declined" } })).status, 200);
  assert.equal((await call("POST", "/api/pings", { token: sender.token, body: pingInput("after-decline") })).body.error.code, "closed");
  assert.equal((await call("POST", "/api/pings", { token: recipient.token, body: pingInput("reverse-decline", { fromCandidateId: "ISH-1002", toCandidateId: "ISH-1001", recipientId: "aarav" }) })).body.error.code, "closed");
});
