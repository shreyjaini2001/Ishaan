import test from "node:test";
import assert from "node:assert/strict";
import { request as requestHttp } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createIshaanServer } from "./http.mjs";
import { IshaanStore, DEMO_MEMBERS, SCHEMA_VERSION } from "./store.mjs";
import { cleanProfilePhoto } from "./profile-media.mjs";
import { fictionalPhoto, fictionalBiodata } from "./test-fixtures/media.mjs";

const route = "/api/profiles/ISH-1001/media";
function login(store, id = "aarav") {
  const challenge = store.requestOtp({ phone: DEMO_MEMBERS.find(item => item.id === id).phone });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional gallery tester" }).token;
}
async function setup(t) {
  const api = createIshaanServer({ allowDevAuth: true, seed: true });
  const base = await api.listen(0); t.after(() => api.close());
  const call = async (token, method, path, body) => {
    const response = await fetch(base + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  };
  return { api, base, call, owner: login(api.store) };
}
const upload = (color, category = "personal", caption = "") => ({ kind: "photo", data: fictionalPhoto(color).toString("base64"), category, caption });

test("personal and family uploads share one limit but only personal order chooses the candidate portrait", async t => {
  const { api, call, owner } = await setup(t);
  const family = await call(owner, "POST", route, upload(20, "family", "  परिवार  "));
  assert.equal(family.status, 201);
  const familyId = family.body.photos[0].id;
  assert.equal(family.body.photos[0].caption, "परिवार");
  assert.equal(api.store.getProfile("aarav", "ISH-1001").profile.primaryPhotoId, undefined);
  const first = await call(owner, "POST", route, upload(40));
  const firstId = first.body.photos[0].id;
  assert.equal(first.body.photos[0].category, "personal");
  const second = await call(owner, "POST", route, upload(60));
  const secondId = second.body.photos.filter(item => item.category === "personal")[1].id;
  await call(owner, "POST", route, upload(80, "family"));
  await call(owner, "POST", route, upload(100));
  assert.equal((await call(owner, "POST", route, upload(120, "family"))).body.error.code, "photo_limit");
  const moved = await call(owner, "PATCH", `${route}/${secondId}`, { action: "move", direction: "earlier" });
  assert.equal(moved.status, 200);
  assert.deepEqual(moved.body.photos.filter(item => item.category === "personal").slice(0, 2).map(item => item.id), [secondId, firstId]);
  assert.equal(api.store.getProfile("aarav", "ISH-1001").profile.primaryPhotoId, secondId);
  assert.equal((await call(owner, "PATCH", `${route}/${familyId}`, { action: "makePrimary" })).status, 400);
  const restored = await call(owner, "PATCH", `${route}/${firstId}`, { action: "makePrimary" });
  assert.equal(restored.body.photos[0].id, firstId);
  for (const photo of restored.body.photos.filter(item => item.category === "personal")) await call(owner, "PATCH", `${route}/${photo.id}`, { action: "remove" });
  assert.equal(api.store.getProfile("aarav", "ISH-1001").profile.primaryPhotoId, undefined);
  assert.equal((await call(owner, "GET", route)).body.photos.length, 2);
});

test("duplicate image bytes cannot silently change categories or captions and biodata rejects photo metadata", async t => {
  const { call, owner } = await setup(t);
  const original = await call(owner, "POST", route, upload(20, "family", "Original caption"));
  const duplicate = await call(owner, "POST", route, upload(20, "family", "Changed caption"));
  assert.deepEqual(duplicate.body, original.body);
  const conflict = await call(owner, "POST", route, upload(20));
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, "media_duplicate_category");
  const id = original.body.photos[0].id;
  const caption = await call(owner, "PATCH", `${route}/${id}`, { action: "caption", caption: "  न्यू e\u0301  " });
  assert.equal(caption.body.photos[0].caption, "न्यू é");
  assert.deepEqual((await call(owner, "PATCH", `${route}/${id}`, { action: "caption", caption: "न्यू é" })).body, caption.body);
  for (const metadata of [{ category: "family" }, { caption: "" }, { category: null }]) {
    assert.equal((await call(owner, "POST", route, { kind: "biodata", data: fictionalBiodata().toString("base64"), ...metadata })).status, 400);
  }
  const biodata = await call(owner, "POST", route, { kind: "biodata", data: fictionalBiodata().toString("base64") });
  assert.equal(biodata.status, 201);
  assert.equal("category" in biodata.body.biodata, false);
  assert.equal("caption" in biodata.body.biodata, false);
  assert.equal((await call(owner, "PATCH", `${route}/${biodata.body.biodata.id}`, { action: "caption", caption: "No metadata" })).status, 400);
});

test("caption and movement permissions preserve current full-manager scope and invalid metadata changes nothing", async t => {
  const { api, call, owner } = await setup(t);
  const manager = login(api.store, "suresh"), reader = login(api.store, "rekha"), outsider = login(api.store, "ananya");
  const original = await call(owner, "POST", route, upload(20, "family", "Original caption"));
  const id = original.body.photos[0].id;
  for (const token of [reader, outsider]) assert.equal((await call(token, "PATCH", `${route}/${id}`, { action: "caption", caption: "Forbidden" })).status, 403);
  assert.equal((await call(manager, "PATCH", `${route}/${id}`, { action: "caption", caption: "Approved family caption" })).status, 200);
  const before = (await call(owner, "GET", route)).body;
  for (const body of [{ action: "caption", caption: "x".repeat(161) }, { action: "caption", caption: "hidden\u202e" }, { action: "caption" }, { action: "caption", caption: "value", category: "personal" }, { action: "move", direction: "unknown" }, { action: "move", direction: "later", ownerId: "aarav" }]) {
    assert.equal((await call(owner, "PATCH", `${route}/${id}`, body)).status, 400);
  }
  assert.deepEqual((await call(owner, "GET", route)).body, before);
  assert.equal((await call(owner, "POST", route, { ...upload(40), category: null })).status, 400);
  assert.equal((await call(outsider, "PATCH", "/api/profiles/ISH-1002/media/" + id, { action: "move", direction: "earlier" })).status, 404);
});

test("a streamed caption update rechecks a manager's revoked grant before committing", async t => {
  const { api, base, call, owner } = await setup(t), manager = login(api.store, "suresh");
  const { body: manifest } = await call(owner, "POST", route, upload(20, "family", "Original"));
  const id = manifest.photos[0].id, body = JSON.stringify({ action: "caption", caption: "Should not persist" });
  const accepted = new Promise(resolve => api.server.prependOnceListener("request", resolve));
  let pending;
  const response = new Promise((resolve, reject) => {
    pending = requestHttp(base + `${route}/${id}`, { method: "PATCH", headers: { Authorization: `Bearer ${manager}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } }, result => { result.resume(); result.on("end", () => resolve(result.statusCode)); });
    pending.on("error", reject); pending.write(body.slice(0, -1));
  });
  try {
    await accepted;
    api.store.decideGrant("aarav", "g1", { status: "revoked", level: "full" });
    pending.end(body.at(-1));
    assert.equal(await response, 403);
    assert.equal((await call(owner, "GET", route)).body.photos[0].caption, "Original");
  } finally { pending.destroy(); await response.catch(() => {}); }
});

test("schema eight gallery migration preserves every file byte and identifier and defaults legacy images to personal", async () => {
  const directory = mkdtempSync(join(tmpdir(), "ishaan-gallery-")), dbPath = join(directory, "media.sqlite");
  let store;
  try {
    store = new IshaanStore({ dbPath, allowDevAuth: true, seed: true });
    const token = login(store);
    store.storeMedia(token, "ISH-1001", "photo", await cleanProfilePhoto(fictionalPhoto(20)));
    store.storeMedia(token, "ISH-1001", "photo", await cleanProfilePhoto(fictionalPhoto(40)));
    store.storeMedia(token, "ISH-1001", "biodata", fictionalBiodata());
    const original = store.listMedia(token, "ISH-1001");
    const files = [...original.photos, original.biodata].map(item => ({ id: item.id, file: store.getMedia(token, "ISH-1001", item.id), uploadedAt: item.uploadedAt }));
    store.db.exec(`
      DROP TABLE biodata_publications; DROP TABLE biodata_documents;
      CREATE TABLE profile_media_v8 AS SELECT id,candidate_id,kind,position,mime_type,content,fingerprint,uploaded_at FROM profile_media;
      DROP TABLE profile_media;
      ALTER TABLE profile_media_v8 RENAME TO profile_media;
      PRAGMA user_version=8;
    `);
    store.close(); store = null;
    store = new IshaanStore({ dbPath, allowDevAuth: true });
    assert.equal(store.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
    assert.deepEqual(store.listMedia(token, "ISH-1001"), original);
    for (const item of files) assert.deepEqual(store.getMedia(token, "ISH-1001", item.id), item.file);
    assert.ok(store.listMedia(token, "ISH-1001").photos.every(item => item.category === "personal" && item.caption === ""));
    const primary = original.photos[0].id;
    store.changeMedia(token, "ISH-1001", primary, { action: "caption", caption: "Preserved after migration" });
    store.close(); store = null;
    store = new IshaanStore({ dbPath, allowDevAuth: true });
    assert.equal(store.listMedia(token, "ISH-1001").photos[0].caption, "Preserved after migration");
    assert.equal(store.getProfile("aarav", "ISH-1001").profile.primaryPhotoId, primary);
  } finally { store?.close(); rmSync(directory, { recursive: true, force: true }); }
});
