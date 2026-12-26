import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "../src/api-client.mjs";
import { createConnectedSession } from "../src/connected-session.mjs";

const profile = { id: "ISH-fictional-biodata", name: "Fictional Candidate", status: "paused" };
const account = { id: "fictional-owner", candidateId: profile.id };
const initial = { account, membership: "member", represented: [{ profile, level: "candidate", permissions: { edit: true } }], grants: [] };
const generated = { id: "fictional-generated", mimeType: "application/pdf", source: "generated", template: "classic", language: "hi", stale: false };
const uploaded = { id: "fictional-uploaded", mimeType: "application/pdf", source: "uploaded" };
const manifest = { photos: [{ id: "family-first", category: "family" }, { id: "personal-main", category: "personal" }], biodata: uploaded, biodataOptions: { uploaded, generated } };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const pending = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const path = operation => `/api/profiles/${profile.id}/biodata/${operation}`;

function workspace() {
  let me = initial;
  const queue = new Map();
  const calls = [];
  const client = createApiClient({ baseUrl: "http://127.0.0.1:8787", fetchImpl: async (url, options) => {
    const pathname = new URL(url).pathname;
    calls.push({ pathname, options });
    const key = `${options.method} ${pathname}`;
    if (queue.has(key)) {
      const waiting = queue.get(key);
      queue.delete(key);
      waiting.arrived.resolve(options);
      return waiting.reply.promise;
    }
    if (pathname === "/api/health") return json({ mode: "local-development", authentication: "development-otp-no-sms" });
    if (pathname === "/api/dev/otp/request") return json({ challengeId: "fictional", devCode: "123456" });
    if (pathname === "/api/dev/otp/verify") return json({ token: "fictional-test-session", account: me.account });
    if (pathname === "/api/auth/logout") return json({ ok: true });
    if (pathname === "/api/me") return json(me);
    if (["/api/profiles", "/api/saved", "/api/pings", "/api/catalogue/parivaars"].includes(pathname)) return json({ items: [], total: 0 });
    throw new Error(`Unexpected request: ${key}`);
  } });
  const session = createConnectedSession({ client });
  const signIn = async () => {
    assert.ok(await session.requestOtp("+19995550876"));
    assert.ok(await session.verifyOtp("123456", "Fictional Candidate"));
  };
  const hold = (method, pathname) => {
    const waiting = { arrived: pending(), reply: pending() };
    queue.set(`${method} ${pathname}`, waiting);
    return waiting;
  };
  return { client, session, calls, signIn, hold, switchTo: value => { me = value; } };
}

test("generation sends only explicit design/language and returns owner alternatives without caching them in global views", async () => {
  const { session, signIn, hold } = workspace();
  await signIn();
  const waiting = hold("POST", path("generate"));
  const request = session.generateBiodata(profile.id, { template: "classic", language: "hi", publish: true, accountId: "spoofed" });
  const options = await waiting.arrived.promise;
  assert.deepEqual(JSON.parse(options.body), { template: "classic", language: "hi" });
  assert.equal(options.credentials, "omit");
  assert.equal(options.cache, "no-store");
  assert.ok(options.headers.Authorization);
  waiting.reply.resolve(json(manifest));
  assert.deepEqual(await request, manifest);
  assert.equal(session.getSnapshot().represented[0].profile.primaryPhotoId, "personal-main");
  assert.equal(JSON.stringify(session.getSnapshot()).includes("fictional-generated"), false);
});

test("choosing either document or hiding it uses the same explicit selection endpoint", async () => {
  const { session, signIn, hold } = workspace();
  await signIn();
  for (const fileId of [generated.id, uploaded.id, null]) {
    const waiting = hold("POST", path("select"));
    const request = session.selectBiodata(profile.id, fileId);
    assert.deepEqual(JSON.parse((await waiting.arrived.promise).body), { fileId });
    const result = { ...manifest, biodata: fileId === generated.id ? generated : fileId === uploaded.id ? uploaded : null };
    waiting.reply.resolve(json(result));
    assert.deepEqual(await request, result);
  }
});

test("private generation and selection results cannot cross a shared-device login switch", async () => {
  const { session, signIn, hold, switchTo } = workspace();
  await signIn();
  const draft = hold("POST", path("generate"));
  const choice = hold("POST", path("select"));
  const drafting = assert.rejects(session.generateBiodata(profile.id, { template: "modern", language: "en" }), { code: "authentication_superseded" });
  const choosing = assert.rejects(session.selectBiodata(profile.id, generated.id), { code: "authentication_superseded" });
  await Promise.all([draft.arrived.promise, choice.arrived.promise]);
  switchTo({ account: { id: "another-fictional-member" }, membership: "setup", represented: [], grants: [] });
  await signIn();
  draft.reply.resolve(json(manifest));
  choice.reply.resolve(json({ ...manifest, biodata: generated }));
  await Promise.all([drafting, choosing]);
  assert.equal(session.getSnapshot().account.id, "another-fictional-member");
  assert.deepEqual(session.getSnapshot().represented, []);
  assert.equal(JSON.stringify(session.getSnapshot()).includes(generated.id), false);
});

for (const operation of ["generate", "select"]) test(`late ${operation} result is discarded after membership revocation refresh`, async () => {
  const { session, signIn, hold, switchTo } = workspace();
  await signIn();
  const waiting = hold("POST", path(operation));
  const response = operation === "generate" ? session.generateBiodata(profile.id, { template: "modern", language: "hi" }) : session.selectBiodata(profile.id, generated.id);
  const rejected = assert.rejects(response, { code: "authentication_superseded" });
  await waiting.arrived.promise;
  switchTo({ account, membership: "setup", represented: [], grants: [] });
  await session.refresh();
  waiting.reply.resolve(json(manifest));
  await rejected;
  assert.equal(session.getSnapshot().membership, "setup");
  assert.deepEqual(session.getSnapshot().represented, []);
});

test("an expired login during generation clears existing private profile views", async () => {
  const { session, signIn, hold } = workspace();
  await signIn();
  const waiting = hold("POST", path("generate"));
  const request = assert.rejects(session.generateBiodata(profile.id, { template: "classic", language: "en" }), { code: "authentication_required" });
  await waiting.arrived.promise;
  waiting.reply.resolve(json({ error: { code: "authentication_required" } }, 401));
  await request;
  assert.equal(session.getSnapshot().phase, "signedOut");
  assert.deepEqual(session.getSnapshot().represented, []);
});

test("stale generation selection returns the actionable conflict without discarding the signed-in session", async () => {
  const { session, signIn, hold } = workspace();
  await signIn();
  const scope = session.getSnapshot().mediaScope;
  const waiting = hold("POST", path("select"));
  const request = assert.rejects(session.selectBiodata(profile.id, generated.id), { code: "biodata_stale", status: 409 });
  await waiting.arrived.promise;
  waiting.reply.resolve(json({ error: { code: "biodata_stale" } }, 409));
  await request;
  assert.equal(session.getSnapshot().phase, "ready");
  assert.equal(session.getSnapshot().mediaScope, scope);
  assert.equal(session.getSnapshot().represented[0].profile.primaryPhotoId, undefined);
});

test("generation denial invalidates current membership and cannot expose draft metadata", async () => {
  const { session, signIn, hold, switchTo } = workspace();
  await signIn();
  const scope = session.getSnapshot().mediaScope;
  const waiting = hold("POST", path("generate"));
  const request = assert.rejects(session.generateBiodata(profile.id, { template: "classic", language: "hi" }), { code: "permission" });
  await waiting.arrived.promise;
  switchTo({ account, membership: "setup", represented: [], grants: [] });
  waiting.reply.resolve(json({ error: { code: "permission" } }, 403));
  await request;
  assert.ok(session.getSnapshot().mediaScope > scope);
  assert.equal(session.getSnapshot().membership, "setup");
  assert.deepEqual(session.getSnapshot().represented, []);
});

test("signed-out generation and selection never reach the network", async () => {
  const { session, calls } = workspace();
  await assert.rejects(session.generateBiodata(profile.id, { template: "classic", language: "en" }), { code: "authentication_required" });
  await assert.rejects(session.selectBiodata(profile.id, null), { code: "authentication_required" });
  assert.equal(calls.length, 0);
});

test("private PDF deletion uses the media removal endpoint without changing the selected download", async () => {
  const { session, signIn, hold } = workspace();
  await signIn();
  for (const removed of [generated, uploaded]) {
    const selected = removed === generated ? uploaded : generated;
    const waiting = hold("PATCH", `/api/profiles/${profile.id}/media/${removed.id}`);
    const request = session.updateProfileMedia(profile.id, removed.id, "remove");
    assert.deepEqual(JSON.parse((await waiting.arrived.promise).body), { action: "remove" });
    waiting.reply.resolve(json({ ...manifest, biodata: selected, biodataOptions: { uploaded: removed === uploaded ? null : uploaded, generated: removed === generated ? null : generated } }));
    const result = await request;
    assert.equal(result.biodata.id, selected.id);
    assert.equal(result.biodataOptions[removed.source], null);
  }
});
