import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { createIshaanServer } from "./http.mjs";
import { DEMO_MEMBERS } from "./store.mjs";
import { fictionalBiodata } from "./test-fixtures/media.mjs";

const candidateId = "ISH-1001";
const mediaPath = `/api/profiles/${candidateId}/media`;
const documentPath = `/api/profiles/${candidateId}/biodata`;
function login(store, id) {
  const challenge = store.requestOtp({ phone: DEMO_MEMBERS.find(member => member.id === id).phone });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional document reviewer" }).token;
}
// Native HTTP avoids the platform's ephemeral-port/browser-blocklist mismatch.
function call(base, token, method, path, body) {
  return new Promise((resolve, reject) => {
    const content = body === undefined ? undefined : JSON.stringify(body);
    const outgoing = request(base + path, { method, headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(content === undefined ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(content) }),
    } }, response => {
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("end", () => {
        try { resolve({ status: response.statusCode, headers: response.headers, body: JSON.parse(Buffer.concat(chunks).toString()) }); }
        catch (error) { reject(error); }
      });
      response.on("error", reject);
    });
    outgoing.on("error", reject);
    outgoing.end(content);
  });
}
async function setup(t) {
  const api = createIshaanServer({ allowDevAuth: true, seed: true });
  const base = await api.listen(0);
  t.after(() => api.close());
  return { api, base, owner: login(api.store, "aarav"), manager: login(api.store, "suresh"), viewer: login(api.store, "ananya") };
}
async function generate(base, token, template = "classic", language = "en") {
  const result = await call(base, token, "POST", documentPath + "/generate", { template, language });
  assert.ok([200, 201].includes(result.status), JSON.stringify(result.body));
  return result.body;
}

test("biodata security: unpublished variants remain private even to a full manager who knows their IDs", async t => {
  const { base, owner, manager, viewer } = await setup(t);
  const upload = await call(base, owner, "POST", mediaPath, { kind: "biodata", data: fictionalBiodata().toString("base64") });
  assert.equal(upload.status, 201, JSON.stringify(upload.body));
  const uploadedId = upload.body.biodata.id;
  const draft = await generate(base, owner);
  const generatedId = draft.biodataOptions.generated.id;
  assert.equal(draft.biodata.id, uploadedId);
  for (const token of [manager, viewer]) {
    const manifest = await call(base, token, "GET", mediaPath);
    assert.equal(manifest.status, 200);
    assert.equal(manifest.headers["cache-control"], "no-store");
    assert.equal(manifest.body.biodata.id, uploadedId);
    assert.equal(manifest.body.biodataOptions, undefined);
    assert.ok(!JSON.stringify(manifest.body).includes(generatedId));
    assert.equal((await call(base, token, "GET", `${mediaPath}/${generatedId}`)).status, 404);
    assert.equal((await call(base, token, "POST", documentPath + "/generate", { template: "classic", language: "en" })).status, 403);
    assert.equal((await call(base, token, "POST", documentPath + "/select", { fileId: generatedId })).status, 403);
  }
  assert.equal((await call(base, owner, "GET", `${mediaPath}/${generatedId}`)).status, 200);
  assert.equal((await call(base, owner, "POST", documentPath + "/select", { fileId: generatedId })).status, 200);
  for (const token of [manager, viewer]) {
    assert.equal((await call(base, token, "GET", `${mediaPath}/${uploadedId}`)).status, 404);
    assert.equal((await call(base, token, "GET", `${mediaPath}/${generatedId}`)).status, 200);
  }
  assert.equal((await call(base, owner, "GET", `${mediaPath}/${uploadedId}`)).status, 200);
});

test("biodata security: regeneration never changes selected bytes and withdrawal has no fallback", async t => {
  const { base, owner, viewer } = await setup(t);
  const first = (await generate(base, owner)).biodataOptions.generated;
  await call(base, owner, "POST", documentPath + "/select", { fileId: first.id });
  const before = await call(base, viewer, "GET", `${mediaPath}/${first.id}`);
  const second = await generate(base, owner, "modern", "hi");
  assert.notEqual(second.biodataOptions.generated.id, first.id);
  assert.equal(second.biodata.id, first.id);
  assert.deepEqual((await call(base, viewer, "GET", `${mediaPath}/${first.id}`)).body, before.body);
  assert.equal((await call(base, viewer, "GET", `${mediaPath}/${second.biodataOptions.generated.id}`)).status, 404);
  const withdrawn = await call(base, owner, "POST", documentPath + "/select", { fileId: null });
  assert.equal(withdrawn.status, 200);
  assert.equal(withdrawn.body.biodata, null);
  assert.equal((await call(base, viewer, "GET", mediaPath)).body.biodata, null);
  assert.equal((await call(base, viewer, "GET", `${mediaPath}/${first.id}`)).status, 404);
});

test("biodata security: stale drafts and foreign document IDs cannot change the selected download", async t => {
  const { base, owner, viewer } = await setup(t);
  const original = await call(base, owner, "POST", mediaPath, { kind: "biodata", data: fictionalBiodata().toString("base64") });
  const draft = (await generate(base, owner)).biodataOptions.generated;
  const update = await call(base, owner, "PATCH", `/api/profiles/${candidateId}`, { about: "A newly saved fictional introduction." });
  assert.equal(update.status, 200);
  const stale = await call(base, owner, "POST", documentPath + "/select", { fileId: draft.id });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error.code, "biodata_stale");
  const foreign = await call(base, viewer, "POST", "/api/profiles/ISH-1002/biodata/generate", { template: "modern", language: "en" });
  assert.ok([200, 201].includes(foreign.status));
  assert.equal((await call(base, owner, "POST", documentPath + "/select", { fileId: foreign.body.biodataOptions.generated.id })).status, 404);
  const latest = await call(base, viewer, "GET", mediaPath);
  assert.equal(latest.body.biodata.id, original.body.biodata.id);
  for (const payload of [{ template: "classic", language: "en", profile: { name: "Injected" } }, { template: "../../private", language: "en" }, { template: "modern", language: "xx" }])
    assert.equal((await call(base, owner, "POST", documentPath + "/generate", payload)).status, 400);
  assert.equal((await call(base, undefined, "POST", documentPath + "/generate", { template: "classic", language: "en" })).status, 401);
});

test("biodata security: source edits and session expiry during rendering cannot commit a draft", async t => {
  const { api, base, owner } = await setup(t);
  let reached, finish;
  const resetGate = () => {
    const started = new Promise(resolve => { reached = resolve; });
    const result = new Promise(resolve => { finish = resolve; });
    api.store.biodata.render = async profile => {
      assert.equal(profile.phone, undefined);
      assert.equal(profile.verification, undefined);
      assert.equal(profile.token, undefined);
      reached();
      return result;
    };
    return started;
  };
  let started = resetGate();
  const changing = call(base, owner, "POST", documentPath + "/generate", { template: "classic", language: "en" });
  await started;
  assert.equal((await call(base, owner, "PATCH", `/api/profiles/${candidateId}`, { about: "Changed while the fictional document was rendering." })).status, 200);
  finish(fictionalBiodata());
  const changed = await changing;
  assert.equal(changed.status, 409);
  assert.equal(changed.body.error.code, "biodata_source_changed");
  assert.equal(api.store.db.prepare("SELECT count(*) AS n FROM biodata_documents").get().n, 0);
  started = resetGate();
  const expiring = call(base, owner, "POST", documentPath + "/generate", { template: "modern", language: "hi" });
  await started;
  assert.equal((await call(base, owner, "POST", "/api/auth/logout", {})).status, 200);
  finish(fictionalBiodata());
  assert.equal((await expiring).status, 401);
  assert.equal(api.store.db.prepare("SELECT count(*) AS n FROM biodata_documents").get().n, 0);
});
