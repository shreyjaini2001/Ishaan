import test from "node:test";
import assert from "node:assert/strict";
import { createConnectedSession, profilePayload, resolveDevelopmentEndpoint } from "../src/connected-session.mjs";

const draft = () => ({ name: "Fictional Member", height: "१६५", workCity: "Example City",
  contacts: [{ name: "Fictional Mother", relation: "mother", phone: "+19995550901", preferred: true, whatsapp: false }],
  eventId: { code: "00054", eventName: "Example event", year: "२०२०" },
  siblingSummary: { brothersMarried: "०" }, marital: "never" });
function fixture() {
  let signedIn = false, serial = 0;
  const profile = { id: "ISH-1001", name: "Fictional Member", status: "active" };
  const client = {
    clearSession() { signedIn = false; }, hasSession: () => signedIn,
    async logout() { signedIn = false; },
    async health() { return { mode: "local-development", authentication: "development-otp-no-sms" }; },
    async requestOtp() { return { challengeId: "challenge", devCode: "654321", expiresAt: 1 }; },
    async verifyOtp() { signedIn = true; return { account: { id: "candidate", name: "Fictional Member", candidateId: profile.id } }; },
    async me() { return { account: { id: "candidate", candidateId: profile.id }, membership: "member", grants: [], represented: [{ profile, level: "candidate", relation: "self", permissions: { send: true, edit: true, publish: true, approve: true } }] }; },
    async listProfiles() { return { items: [], total: 0 }; }, async listSaved() { return { items: [] }; }, async listPings() { return { items: [] }; },
    async listParivaars() { return { items: [] }; },
    async interestContext() { return { fromCandidateId: profile.id, toCandidateId: "ISH-1002", canSend: true, remaining: 3, recipients: [{ id: "recipient", audience: [] }] }; },
  };
  const session = createConnectedSession({ client, requestId: () => `request_${++serial}` });
  const login = async () => { await session.requestOtp("+19995550101"); await session.verifyOtp("654321", "Fictional Member"); };
  return { client, session, login };
}

test("connected mode accepts only explicit loopback service origins", () => {
  assert.equal(resolveDevelopmentEndpoint("http://localhost:8787/"), "http://localhost:8787");
  for (const url of ["https://example.com", "http://127.0.0.1.evil.invalid", "http://user:pass@localhost:8787", "http://localhost:8787/api", "http://localhost:8787?phone=x", "http://192.168.1.5:8787"]) assert.throws(() => resolveDevelopmentEndpoint(url));
});
test("API form payload preserves reviewed public fields and excludes identity, authority, and local files", () => {
  const result = profilePayload({ ...draft(), phone: "+19995550101", email: "fictional@example.invalid", verified: true, accountId: "spoof", status: "active", id: "ISH-FAKE", photos: ["private-data"], biodata: { data: "private-data" }, permissions: { edit: true } });
  assert.equal(result.height, 165); assert.equal(result.eventId.code, "00054"); assert.equal(result.eventId.year, "2020");
  assert.equal(result.siblingSummary.brothersMarried, 0); assert.equal(result.siblingSummary.brothersUnmarried, null);
  for (const key of ["phone", "email", "verified", "accountId", "status", "id", "photos", "biodata", "permissions"]) assert.ok(!Object.hasOwn(result, key));
});
test("a retried interest after uncertain delivery reuses its request key", async () => {
  const { client, session, login } = fixture(); await login(); await session.openInterest("ISH-1002");
  const keys = [];
  client.sendPing = async (payload) => { keys.push(payload.requestId); if (keys.length === 1) throw Object.assign(new Error(), { status: 0, code: "timeout" }); return { ping: { id: "once" }, remaining: 2 }; };
  assert.equal(await session.sendInterest({ recipientId: "recipient", templateId: "interest" }), null);
  assert.equal(session.getSnapshot().error.code, "timeout");
  assert.equal((await session.sendInterest({ recipientId: "recipient", templateId: "interest" })).ping.id, "once");
  assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]);
});
test("a confirmed write remains confirmed when the follow-up refresh fails", async () => {
  const { client, session, login } = fixture(); await login(); await session.openInterest("ISH-1002");
  client.sendPing = async () => ({ ping: { id: "confirmed" }, remaining: 2 });
  client.listSaved = async () => { throw Object.assign(new Error(), { code: "network_error", status: 0 }); };
  const result = await session.sendInterest({ recipientId: "recipient", templateId: "interest" });
  assert.equal(result.ping.id, "confirmed"); assert.equal(session.getSnapshot().error.code, "refresh_failed");
  assert.equal(session.getSnapshot().interest, null);
});
test("unconfirmed profile creation retries retain one idempotency key", async () => {
  const { client, session, login } = fixture(); await login(); const keys = [];
  client.createProfile = async (_payload, key) => { keys.push(key); if (keys.length === 1) throw Object.assign(new Error(), { code: "network_error", status: 0 }); return { profile: { id: "ISH-1010" } }; };
  assert.equal(await session.saveProfile(draft()), null);
  assert.equal((await session.saveProfile(draft())).profile.id, "ISH-1010");
  assert.equal(keys[0], keys[1]);
});
