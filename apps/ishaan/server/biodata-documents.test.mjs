import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IshaanStore, DEMO_MEMBERS, SCHEMA_VERSION } from "./store.mjs";
import { cleanProfilePhoto } from "./profile-media.mjs";
import { fictionalBiodata, fictionalPhoto } from "./test-fixtures/media.mjs";

const candidateId = "ISH-1001";
const choice = { template: "classic", language: "en" };
const error = code => value => value?.code === code;
function login(store, id = "aarav") {
  const challenge = store.requestOtp({ phone: DEMO_MEMBERS.find(member => member.id === id).phone });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional document tester" }).token;
}
function setup(t, options = {}) {
  const store = new IshaanStore({ allowDevAuth: true, seed: true, ...options });
  t.after(() => store.close());
  let serial = 0;
  store.biodata.render = async () => fictionalBiodata([`Fictional generated document ${++serial}`]);
  return { store, token: login(store), viewer: login(store, "ananya"), manager: login(store, "suresh") };
}
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test("schema nine migration preserves original bytes and selects existing uploaded biodata", () => {
  const directory = mkdtempSync(join(tmpdir(), "ishaan-biodata-v9-")), dbPath = join(directory, "test.sqlite");
  let store;
  try {
    store = new IshaanStore({ dbPath, allowDevAuth: true, seed: true });
    const token = login(store), viewer = login(store, "ananya");
    const original = store.storeMedia(token, candidateId, "biodata", fictionalBiodata()).biodata;
    const originalFile = store.getMedia(token, candidateId, original.id);
    store.db.exec("DROP TABLE biodata_publications; DROP TABLE biodata_documents; PRAGMA user_version=9;");
    store.close(); store = new IshaanStore({ dbPath, allowDevAuth: true });
    assert.equal(store.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
    assert.deepEqual(store.listMedia(viewer, candidateId).biodata, original);
    assert.deepEqual(store.listMedia(token, candidateId).biodataOptions, { uploaded: original, generated: null });
    assert.deepEqual(store.getMedia(viewer, candidateId, original.id), originalFile);
    assert.deepEqual(store.db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { store?.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("generation retains uploaded source, publishes nothing and shares no private variants with managers", async t => {
  const { store, token, viewer, manager } = setup(t);
  const uploaded = store.storeMedia(token, candidateId, "biodata", fictionalBiodata()).biodata;
  const generated = await store.biodata.generate(token, candidateId, choice);
  const draft = generated.biodataOptions.generated;
  assert.equal(generated.biodata.id, uploaded.id);
  assert.deepEqual(generated.biodataOptions.uploaded, uploaded);
  assert.equal(draft.source, "generated");
  assert.equal(draft.stale, false);
  assert.equal(store.getMedia(token, candidateId, draft.id).mimeType, "application/pdf");
  for (const actor of [viewer, manager]) {
    assert.equal(store.listMedia(actor, candidateId).biodata.id, uploaded.id);
    assert.equal("biodataOptions" in store.listMedia(actor, candidateId), false);
    assert.throws(() => store.getMedia(actor, candidateId, draft.id), error("not_found"));
    await assert.rejects(store.biodata.generate(actor, candidateId, choice), error("permission"));
    assert.throws(() => store.biodata.select(actor, candidateId, { fileId: draft.id }), error("permission"));
  }
});

test("regeneration keeps selected bytes immutable and stores only selected snapshot plus latest draft", async t => {
  const { store, token, viewer } = setup(t);
  const first = (await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated;
  store.biodata.select(token, candidateId, { fileId: first.id });
  const selectedBytes = store.getMedia(viewer, candidateId, first.id);
  const second = (await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated;
  const third = await store.biodata.generate(token, candidateId, { template: "modern", language: "hi" });
  assert.equal(third.biodata.id, first.id);
  assert.equal(third.biodataOptions.generated.template, "modern");
  assert.equal(third.biodataOptions.generated.language, "hi");
  assert.deepEqual(store.getMedia(viewer, candidateId, first.id), selectedBytes);
  assert.throws(() => store.getMedia(token, candidateId, second.id), error("not_found"));
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM biodata_documents WHERE candidate_id=?").get(candidateId).n, 2);
  const published = store.biodata.select(token, candidateId, { fileId: third.biodataOptions.generated.id });
  assert.equal(published.biodata.id, third.biodataOptions.generated.id);
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM biodata_documents WHERE candidate_id=?").get(candidateId).n, 1);
  assert.throws(() => store.getMedia(token, candidateId, first.id), error("not_found"));
});

test("withdrawing or deleting selected generated document never falls back to uploaded original", async t => {
  const { store, token, viewer } = setup(t);
  const uploaded = store.storeMedia(token, candidateId, "biodata", fictionalBiodata()).biodata;
  const draft = (await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated;
  store.biodata.select(token, candidateId, { fileId: draft.id });
  assert.throws(() => store.getMedia(viewer, candidateId, uploaded.id), error("not_found"));
  let manifest = store.biodata.select(token, candidateId, { fileId: null });
  assert.equal(manifest.biodata, null);
  assert.equal(manifest.biodataOptions.uploaded.id, uploaded.id);
  assert.equal(manifest.biodataOptions.generated.id, draft.id);
  assert.throws(() => store.getMedia(viewer, candidateId, draft.id), error("not_found"));
  store.biodata.select(token, candidateId, { fileId: draft.id });
  manifest = store.changeMedia(token, candidateId, draft.id, { action: "remove" });
  assert.equal(manifest.biodata, null);
  assert.equal(manifest.biodataOptions.generated, null);
  assert.equal(manifest.biodataOptions.uploaded.id, uploaded.id);
  assert.equal(store.listMedia(viewer, candidateId).biodata, null);
});

test("selecting an outdated draft is rejected while selected stale bytes remain available and retry-safe", async t => {
  const { store, token, viewer } = setup(t);
  const selected = (await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated;
  store.biodata.select(token, candidateId, { fileId: selected.id });
  const draft = (await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated;
  store.updateProfile("aarav", candidateId, { job: "Updated role" }, token);
  const manifest = store.listMedia(token, candidateId);
  assert.equal(manifest.biodata.stale, true);
  assert.equal(manifest.biodataOptions.generated.stale, true);
  assert.throws(() => store.biodata.select(token, candidateId, { fileId: draft.id }), error("biodata_stale"));
  assert.equal(store.biodata.select(token, candidateId, { fileId: selected.id }).biodata.id, selected.id);
  assert.equal(store.getMedia(viewer, candidateId, selected.id).mimeType, "application/pdf");
  store.biodata.select(token, candidateId, { fileId: null });
  assert.throws(() => store.biodata.select(token, candidateId, { fileId: draft.id }), error("biodata_stale"));
});

test("pausing a profile leaves source fresh, but changing the first personal photo makes it stale", async t => {
  const { store, token } = setup(t);
  const first = await cleanProfilePhoto(fictionalPhoto(20)), second = await cleanProfilePhoto(fictionalPhoto(40));
  store.storeMedia(token, candidateId, "photo", first);
  const manifest = store.storeMedia(token, candidateId, "photo", second);
  await store.biodata.generate(token, candidateId, choice);
  store.updateProfile("aarav", candidateId, { status: "paused" }, token);
  assert.equal(store.listMedia(token, candidateId).biodataOptions.generated.stale, false);
  store.changeMedia(token, candidateId, manifest.photos[1].id, { action: "makePrimary" });
  assert.equal(store.listMedia(token, candidateId).biodataOptions.generated.stale, true);
});

test("render receives only saved published details and normalized personal photo bytes", async t => {
  const { store, token } = setup(t);
  const familyPhoto = await cleanProfilePhoto(fictionalPhoto(20)), personalPhoto = await cleanProfilePhoto(fictionalPhoto(40));
  store.storeMedia(token, candidateId, "photo", familyPhoto, { category: "family" });
  store.storeMedia(token, candidateId, "photo", personalPhoto);
  const stored = JSON.parse(store.db.prepare("SELECT data FROM profiles WHERE id=?").get(candidateId).data);
  stored.privateNotes = "must not render";
  store.db.prepare("UPDATE profiles SET data=? WHERE id=?").run(JSON.stringify(stored), candidateId);
  let received;
  store.biodata.render = async (profile, options) => { received = { profile, options }; return fictionalBiodata(); };
  await store.biodata.generate(token, candidateId, choice);
  assert.deepEqual(received.options.photo, personalPhoto);
  assert.equal(received.profile.name, stored.name);
  assert.deepEqual(received.profile.contacts, stored.contacts);
  for (const field of ["privateNotes", "accounts", "phone", "sessions", "grants", "pings", "familyClaims", "primaryDemo", "status"]) assert.equal(received.profile[field], undefined);
  assert.ok(!JSON.stringify(received.profile).includes(DEMO_MEMBERS[0].phone));
});

test("profile mutation during asynchronous rendering discards output and preserves the selected PDF", async t => {
  const { store, token } = setup(t);
  const uploaded = store.storeMedia(token, candidateId, "biodata", fictionalBiodata()).biodata;
  const render = deferred(); store.biodata.render = () => render.promise;
  const result = store.biodata.generate(token, candidateId, choice);
  store.updateProfile("aarav", candidateId, { company: "Updated saved company" }, token);
  render.resolve(fictionalBiodata());
  await assert.rejects(result, error("biodata_source_changed"));
  assert.equal(store.listMedia(token, candidateId).biodata.id, uploaded.id);
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM biodata_documents").get().n, 0);
});

test("logout or session expiry during rendering prevents storing a generated draft", async t => {
  for (const expire of [false, true]) {
    let now = Date.now();
    const { store, token } = setup(t, { now: () => now });
    const render = deferred(); store.biodata.render = () => render.promise;
    const result = store.biodata.generate(token, candidateId, choice);
    if (expire) now += 25 * 60 * 60 * 1000; else store.logout(token);
    render.resolve(fictionalBiodata());
    await assert.rejects(result, error("authentication_required"));
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM biodata_documents").get().n, 0);
  }
});

test("generation concurrency is bounded and rejected/invalid output releases its slot", async t => {
  const { store, token, viewer } = setup(t);
  const render = deferred(); store.biodata.render = () => render.promise;
  const first = store.biodata.generate(token, candidateId, choice);
  await assert.rejects(store.biodata.generate(token, candidateId, choice), error("rate_limited"));
  const second = store.biodata.generate(viewer, "ISH-1002", choice);
  const thirdToken = login(store, "kavya");
  await assert.rejects(store.biodata.generate(thirdToken, "ISH-1003", choice), error("rate_limited"));
  render.resolve(Buffer.from("not a PDF"));
  await assert.rejects(first, error("biodata_generation_failed"));
  await assert.rejects(second, error("biodata_generation_failed"));
  assert.equal(store.biodata.inFlight.size, 0);
  store.biodata.render = async () => fictionalBiodata();
  assert.ok((await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated);
});

test("foreign generated IDs and malformed selection cannot change another candidate's document", async t => {
  const { store, token, viewer } = setup(t);
  const draft = (await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated;
  assert.throws(() => store.biodata.select(viewer, "ISH-1002", { fileId: draft.id }), error("not_found"));
  assert.throws(() => store.biodata.select(token, candidateId, {}), error("validation"));
  assert.throws(() => store.biodata.select(token, candidateId, { fileId: draft.id, source: "uploaded" }), error("unknown_fields"));
  await assert.rejects(store.biodata.generate(token, candidateId, { ...choice, profile: { name: "Unreviewed" } }), error("unknown_fields"));
  await assert.rejects(store.biodata.generate(token, candidateId, { template: "unknown", language: "en" }), error("validation"));
});

test("uploaded replacement is explicit selection, and removing an unselected original preserves generated publication", async t => {
  const { store, token, viewer } = setup(t);
  const uploaded = store.storeMedia(token, candidateId, "biodata", fictionalBiodata()).biodata;
  const generated = (await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated;
  store.biodata.select(token, candidateId, { fileId: generated.id });
  const removed = store.changeMedia(token, candidateId, uploaded.id, { action: "remove" });
  assert.equal(removed.biodata.id, generated.id);
  assert.equal(removed.biodataOptions.uploaded, null);
  const replacement = store.storeMedia(token, candidateId, "biodata", fictionalBiodata(["Replacement original"]));
  assert.equal(replacement.biodata.source, "uploaded");
  assert.equal(replacement.biodataOptions.generated.id, generated.id);
  assert.throws(() => store.getMedia(viewer, candidateId, generated.id), error("not_found"));
  store.biodata.select(token, candidateId, { fileId: null });
  const repeated = store.storeMedia(token, candidateId, "biodata", fictionalBiodata(["Replacement original"]));
  assert.equal(repeated.biodata.id, replacement.biodata.id);
});

test("renderer errors are bounded and generic failures never echo input or internal errors", async t => {
  const { store, token } = setup(t);
  store.biodata.render = async () => { const failure = new Error("Private internal error"); failure.code = "biodata_unsupported_text"; throw failure; };
  await assert.rejects(store.biodata.generate(token, candidateId, choice), failure => failure.status === 422 && failure.code === "biodata_unsupported_text" && failure.message === failure.code);
  store.biodata.render = async () => { throw new Error("Private filesystem detail"); };
  await assert.rejects(store.biodata.generate(token, candidateId, choice), failure => failure.status === 500 && failure.message === "biodata_generation_failed");
  store.biodata.render = async () => Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(5 * 1024 * 1024)]);
  await assert.rejects(store.biodata.generate(token, candidateId, choice), error("biodata_generation_failed"));
  assert.equal(store.biodata.inFlight.size, 0);
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM biodata_documents").get().n, 0);
});

test("repeated generation has a persistent per-owner rate limit", async t => {
  let now = Date.now();
  const { store, token } = setup(t, { now: () => now });
  for (let n = 0; n < 10; n++) await store.biodata.generate(token, candidateId, choice);
  await assert.rejects(store.biodata.generate(token, candidateId, choice), error("rate_limited"));
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM biodata_documents").get().n, 1);
  now += 16 * 60 * 1000;
  assert.ok((await store.biodata.generate(token, candidateId, choice)).biodataOptions.generated);
});
