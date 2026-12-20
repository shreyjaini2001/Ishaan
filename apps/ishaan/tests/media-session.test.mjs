import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "../src/api-client.mjs";
import { createConnectedSession } from "../src/connected-session.mjs";

const candidate = { id: "ISH-private", name: "Fictional Candidate", status: "paused" };
const owner = { id: "fictional-owner", candidateId: candidate.id };
const representative = { id: "fictional-representative", candidateId: null };
const nextMember = { id: "fictional-next-member", candidateId: null };
const token = "a".repeat(64);
const data = "RmljdGlvbmFsIGRhdGE=";
const filePath = `/api/profiles/${candidate.id}/media/fictional-file`;
const representation = (level) => ({ profile: candidate, level, permissions: { edit: true } });
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function pending() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function workspace(initial) {
  let me = initial;
  const waiting = new Map();
  const client = createApiClient({
    baseUrl: "http://127.0.0.1:8787",
    fetchImpl: async (url, options) => {
      const path = new URL(url).pathname;
      const key = `${options.method} ${path}`;
      if (waiting.has(key)) {
        assert.equal(options.headers.Authorization, `Bearer ${token}`);
        assert.equal(options.credentials, "omit");
        assert.equal(options.cache, "no-store");
        const queued = waiting.get(key);
        waiting.delete(key);
        queued.arrived.resolve(options);
        return queued.reply.promise;
      }
      if (path === "/api/health") return json({ mode: "local-development", authentication: "development-otp-no-sms" });
      if (path === "/api/dev/otp/request") return json({ challengeId: "fictional-challenge", devCode: "123456" });
      if (path === "/api/dev/otp/verify") return json({ token, account: me.account });
      if (path === "/api/auth/logout") return json({ ok: true });
      if (path === "/api/me") return json(me);
      if (["/api/profiles", "/api/saved", "/api/pings", "/api/catalogue/parivaars"].includes(path)) return json({ items: [], total: 0 });
      throw new Error(`Unexpected request ${key}`);
    },
  });
  const session = createConnectedSession({ client });
  const signIn = async () => {
    assert.ok(await session.requestOtp("+19995550781"));
    assert.ok(await session.verifyOtp("123456", "Fictional Tester"));
    assert.equal(session.getSnapshot().account.id, me.account.id);
  };
  const hold = (method, path) => {
    const queued = { arrived: pending(), reply: pending() };
    waiting.set(`${method} ${path}`, queued);
    return queued;
  };
  return { session, signIn, hold, switchTo: (value) => { me = value; } };
}

test("late private file bytes and PDF suggestions cannot return after shared-device account switching", async () => {
  const { session, signIn, hold, switchTo } = workspace({ account: owner, membership: "member", represented: [representation("candidate")], grants: [] });
  await signIn();
  const file = hold("GET", filePath), preview = hold("POST", "/api/biodata/preview");
  const readFile = assert.rejects(session.getMediaFile(candidate.id, "fictional-file"), { code: "authentication_superseded" });
  const readPreview = assert.rejects(session.previewBiodata(data), { code: "authentication_superseded" });
  await file.arrived.promise;
  assert.deepEqual(JSON.parse((await preview.arrived.promise).body), { data });
  switchTo({ account: nextMember, membership: "setup", represented: [], grants: [] });
  await signIn();
  file.reply.resolve(json({ mimeType: "application/pdf", data }));
  preview.reply.resolve(json({ status: "review", suggestions: [{ field: "city", value: "Fictional City" }] }));
  await Promise.all([readFile, readPreview]);
  assert.equal(session.getSnapshot().account.id, nextMember.id);
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(data));
  assert.ok(!JSON.stringify(session.getSnapshot()).includes("Fictional City"));
});

test("late media from a revoked link is discarded once refresh applies the updated membership", async () => {
  const { session, signIn, hold, switchTo } = workspace({ account: representative, membership: "member", represented: [representation("full")], grants: [] });
  await signIn();
  const file = hold("GET", filePath);
  const read = assert.rejects(session.getMediaFile(candidate.id, "fictional-file"), (error) => {
    assert.match(error.code, /^(authentication_superseded|permission|candidate_or_approved_link_required|not_found|media_scope_changed)$/);
    return true;
  });
  await file.arrived.promise;
  switchTo({ account: representative, membership: "setup", represented: [], grants: [] });
  assert.ok(await session.refresh());
  file.reply.resolve(json({ mimeType: "application/pdf", data }));
  await read;
  assert.deepEqual(session.getSnapshot().represented, []);
  assert.ok(!JSON.stringify(session.getSnapshot()).includes(data));
});

test("media authentication failure clears the connected session and its representation", async () => {
  const { session, signIn, hold } = workspace({ account: owner, membership: "member", represented: [representation("candidate")], grants: [] });
  await signIn();
  const file = hold("GET", filePath);
  const read = assert.rejects(session.getMediaFile(candidate.id, "fictional-file"), { code: "authentication_required" });
  await file.arrived.promise;
  file.reply.resolve(json({ error: { code: "authentication_required" } }, 401));
  await read;
  assert.equal(session.getSnapshot().phase, "signedOut");
  assert.equal(session.getSnapshot().account, null);
  assert.deepEqual(session.getSnapshot().represented, []);
});

test("an expired current login is cleared when a media response arrives after a refresh", async () => {
  const { session, signIn, hold } = workspace({ account: owner, membership: "member", represented: [representation("candidate")], grants: [] });
  await signIn();
  const file = hold("GET", filePath);
  const read = assert.rejects(session.getMediaFile(candidate.id, "fictional-file"), { code: "authentication_required" });
  await file.arrived.promise;
  assert.ok(await session.refresh());
  assert.equal(session.getSnapshot().represented[0].profile.id, candidate.id);

  file.reply.resolve(json({ error: { code: "authentication_required" } }, 401));
  await read;
  assert.equal(session.getSnapshot().phase, "signedOut");
  assert.equal(session.getSnapshot().account, null);
  assert.deepEqual(session.getSnapshot().represented, []);
  assert.deepEqual(session.getSnapshot().profiles, []);
});

test("an older dashboard refresh cannot restore access after a media denial has established revocation", async () => {
  const { session, signIn, hold, switchTo } = workspace({ account: representative, membership: "member", represented: [representation("full")], grants: [] });
  await signIn();
  const list = hold("GET", "/api/profiles");
  const refresh = session.refresh();
  await list.arrived.promise;
  assert.equal(session.getSnapshot().represented[0].profile.id, candidate.id);

  switchTo({ account: representative, membership: "setup", represented: [], grants: [] });
  const file = hold("GET", filePath);
  const denied = assert.rejects(session.getMediaFile(candidate.id, "fictional-file"), { code: "candidate_or_approved_link_required" });
  await file.arrived.promise;
  file.reply.resolve(json({ error: { code: "candidate_or_approved_link_required" } }, 403));
  await denied;
  assert.equal(session.getSnapshot().membership, "setup");

  list.reply.resolve(json({ items: [candidate], total: 1 }));
  await refresh;
  assert.equal(session.getSnapshot().membership, "setup");
  assert.deepEqual(session.getSnapshot().represented, []);
  assert.deepEqual(session.getSnapshot().profiles, []);
});

test("a pending profile open cannot restore private detail after a media denial has established revocation", async () => {
  const { session, signIn, hold, switchTo } = workspace({ account: representative, membership: "member", represented: [representation("full")], grants: [] });
  await signIn();
  const detail = hold("GET", `/api/profiles/${candidate.id}`);
  const opening = session.openProfile(candidate.id);
  await detail.arrived.promise;

  switchTo({ account: representative, membership: "setup", represented: [], grants: [] });
  const file = hold("GET", filePath);
  const denied = assert.rejects(session.getMediaFile(candidate.id, "fictional-file"), { code: "candidate_or_approved_link_required" });
  await file.arrived.promise;
  file.reply.resolve(json({ error: { code: "candidate_or_approved_link_required" } }, 403));
  await denied;
  assert.equal(session.getSnapshot().membership, "setup");

  detail.reply.resolve(json({ profile: candidate, recipients: [] }));
  assert.equal(await opening, null);
  assert.equal(session.getSnapshot().membership, "setup");
  assert.equal(session.getSnapshot().detail, null);
});
