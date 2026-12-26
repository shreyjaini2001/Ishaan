import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { IshaanStore, DEMO_MEMBERS } from "./store.mjs";
import { createIshaanServer } from "./http.mjs";
import { cleanProfilePhoto } from "./profile-media.mjs";
import { fictionalBiodata, fictionalPhoto } from "./test-fixtures/media.mjs";

const candidateId = "ISH-1001";
const choice = { template: "classic", language: "en" };
const error = code => value => value?.code === code;
function login(store, id = "aarav") {
  const challenge = store.requestOtp({ phone: DEMO_MEMBERS.find(member => member.id === id).phone });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional independent reviewer" }).token;
}
function setup(t) {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  t.after(() => store.close());
  let serial = 0;
  store.biodata.render = async () => fictionalBiodata([`Independent document ${++serial}`]);
  return { store, token: login(store), viewer: login(store, "ananya"), manager: login(store, "suresh") };
}
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

test("independent biodata review: pausing and revoking a manager removes current document access", async t => {
  const { store, token, viewer, manager } = setup(t);
  const draft = (await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated;
  store.biodata.select(token, candidateId, { fileId: draft.id });
  store.updateProfile("aarav", candidateId, { status: "paused" }, token);
  assert.throws(() => store.listMedia(viewer, candidateId), error("not_found"));
  assert.throws(() => store.getMedia(viewer, candidateId, draft.id), error("not_found"));
  assert.equal(store.getMedia(manager, candidateId, draft.id).mimeType, "application/pdf");
  assert.equal(store.listMedia(manager, candidateId).biodataOptions, undefined);
  const grant = store.db.prepare("SELECT id FROM grants WHERE candidate_id=? AND account_id=?").get(candidateId, "suresh");
  store.decideGrant("aarav", grant.id, { level: "full", status: "revoked" }, token);
  assert.throws(() => store.listMedia(manager, candidateId), error("candidate_or_approved_link_required"));
  assert.throws(() => store.getMedia(manager, candidateId, draft.id), error("candidate_or_approved_link_required"));
  assert.equal(store.getMedia(token, candidateId, draft.id).mimeType, "application/pdf");
  store.logout(token);
  assert.throws(() => store.getMedia(token, candidateId, draft.id), error("authentication_required"));
});

test("independent biodata review: deleting a private draft cannot delete the separately selected snapshot", async t => {
  const { store, token, viewer, manager } = setup(t);
  const selected = (await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated;
  store.biodata.select(token, candidateId, { fileId: selected.id });
  const selectedBytes = store.getMedia(viewer, candidateId, selected.id);
  const draft = (await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated;
  assert.throws(() => store.changeMedia(manager, candidateId, draft.id, { action: "remove" }), error("permission"));
  assert.throws(() => store.changeMedia(viewer, candidateId, draft.id, { action: "remove" }), error("permission"));
  const result = store.changeMedia(token, candidateId, draft.id, { action: "remove" });
  assert.equal(result.biodataOptions.generated, null);
  assert.equal(result.biodata.id, selected.id);
  assert.deepEqual(store.getMedia(viewer, candidateId, selected.id), selectedBytes);
  assert.throws(() => store.getMedia(token, candidateId, draft.id), error("not_found"));
  store.biodata.select(token, candidateId, { fileId: null });
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM biodata_documents").get().n, 0);
  assert.equal(store.listMedia(viewer, candidateId).biodata, null);
  assert.deepEqual(store.db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("independent biodata review: invalid render output preserves both old draft and selected PDF", async t => {
  const { store, token, viewer } = setup(t);
  const selected = (await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated;
  store.biodata.select(token, candidateId, { fileId: selected.id });
  await store.biodata.generate(token, candidateId, choice);
  const previous = store.listMedia(token, candidateId);
  const selectedBytes = store.getMedia(viewer, candidateId, selected.id);
  store.biodata.render = async () => Buffer.from("non-PDF renderer result");
  await assert.rejects(store.biodata.generate(token, candidateId, choice), error("biodata_generation_failed"));
  assert.deepEqual(store.listMedia(token, candidateId), previous);
  assert.deepEqual(store.getMedia(viewer, candidateId, selected.id), selectedBytes);
  assert.equal(store.biodata.inFlight.size, 0);
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM biodata_documents").get().n, 2);
});

test("independent biodata review: changing the primary portrait during rendering prevents saving stale output", async t => {
  const { store, token } = setup(t);
  store.storeMedia(token, candidateId, "photo", await cleanProfilePhoto(fictionalPhoto(31)));
  const photos = store.storeMedia(token, candidateId, "photo", await cleanProfilePhoto(fictionalPhoto(47))).photos;
  const render = deferred();
  store.biodata.render = () => render.promise;
  const pending = store.biodata.generate(token, candidateId, choice);
  store.changeMedia(token, candidateId, photos[1].id, { action: "makePrimary" });
  render.resolve(fictionalBiodata());
  await assert.rejects(pending, error("biodata_source_changed"));
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM biodata_documents").get().n, 0);
  assert.equal(store.biodata.inFlight.size, 0);
});

test("independent biodata review: unrelated family-gallery edits do not mark the saved-profile source stale", async t => {
  const { store, token } = setup(t);
  const draft = (await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated;
  const uploaded = store.storeMedia(token, candidateId, "photo", await cleanProfilePhoto(fictionalPhoto(61)), { category: "family" });
  store.changeMedia(token, candidateId, uploaded.photos[0].id, { action: "caption", caption: "An optional fictional family picture" });
  assert.equal(store.listMedia(token, candidateId).biodataOptions.generated.stale, false);
  assert.equal(store.biodata.select(token, candidateId, { fileId: draft.id }).biodata.id, draft.id);
});

test("independent biodata review: contact canonicalization ignores formatting but detects changed published digits", async t => {
  const { store, token } = setup(t);
  await store.biodata.generate(token, candidateId, choice);
  store.updateProfile("aarav", candidateId, { status: "paused" }, token);
  assert.equal(store.listMedia(token, candidateId).biodataOptions.generated.stale, false);
  const contacts = store.getProfile("aarav", candidateId).profile.contacts.map((contact, index) =>
    index === 0 ? { ...contact, phone: "+19995550901" } : contact);
  assert.ok(contacts.length > 0);
  store.updateProfile("aarav", candidateId, { contacts }, token);
  assert.equal(store.listMedia(token, candidateId).biodataOptions.generated.stale, true);
});

test("independent biodata review: logout while generation or selection body is streaming rejects the write", async t => {
  const api = createIshaanServer({ allowDevAuth: true, seed: true });
  const base = await api.listen(0);
  t.after(() => api.close());
  let serial = 0;
  api.store.biodata.render = async () => fictionalBiodata([`Streaming review ${++serial}`]);
  for (const action of ["generate", "select"]) {
    const token = login(api.store);
    const draft = (await api.store.biodata.generate(token, candidateId, choice)).biodataOptions.generated;
    const before = api.store.db.prepare("SELECT count(*) AS n FROM biodata_documents").get().n;
    const authorized = deferred();
    const original = api.store.authorizeMediaEdit.bind(api.store);
    api.store.authorizeMediaEdit = (...args) => { const result = original(...args); authorized.resolve(); return result; };
    const body = JSON.stringify(action === "generate" ? choice : { fileId: draft.id });
    let outgoing;
    const result = new Promise((resolve, reject) => {
      outgoing = request(base + `/api/profiles/${candidateId}/biodata/${action}`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
      }, response => {
        const chunks = [];
        response.on("data", chunk => chunks.push(chunk));
        response.on("end", () => resolve({ status: response.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) }));
        response.on("error", reject);
      });
      outgoing.on("error", reject);
      outgoing.write(body.slice(0, 1));
    });
    await authorized.promise;
    api.store.logout(token);
    outgoing.end(body.slice(1));
    const response = await result;
    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, "authentication_required");
    assert.equal(api.store.db.prepare("SELECT count(*) AS n FROM biodata_documents").get().n, before);
    assert.equal(api.store.biodata.publication(candidateId).generated_id ?? null, null);
    api.store.authorizeMediaEdit = original;
  }
});
