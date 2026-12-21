import test from "node:test";
import assert from "node:assert/strict";
import { IshaanStore, DEMO_MEMBERS } from "./store.mjs";
import { cleanProfilePhoto } from "./profile-media.mjs";
import { fictionalPhoto } from "./test-fixtures/media.mjs";

const bad = (code, status = 409) => error => error.code === code && error.status === status;
const input = (overrides = {}) => ({
  name: "Fictional Photo Candidate", dob: "1995-01-02", gender: "female", marital: "never",
  city: "Example City", education: "Example degree", work: "employed", status: "paused",
  contacts: [{ name: "Fictional Photo Candidate", relation: "self", phone: "+19995550881", preferred: true, whatsapp: false }],
  ...overrides,
});
function login(store, phone = "+19995550881") {
  const challenge = store.requestOtp({ phone });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional Photo Tester" });
}
function setup(t) {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  t.after(() => store.close());
  const session = login(store);
  return { store, ...session };
}
const storedProfile = (store, id) => JSON.parse(store.db.prepare("SELECT data FROM profiles WHERE id=?").get(id).data);

test("new profiles cannot publish or forge a seed portrait and rejected creates allocate no identity", t => {
  const { store, account, token } = setup(t);
  const beforeCounter = store.db.prepare("SELECT value FROM counters WHERE name='candidate'").get().value;
  const beforeProfiles = store.db.prepare("SELECT count(*) AS total FROM profiles").get().total;
  assert.throws(() => store.createProfile(account.id, input({ status: "active", variant: 3 }), "photo-active-create", token), bad("personal_photo_required"));
  for (const forged of [{ primaryDemo: true }, { demoOnly: true }, { primaryPhotoId: "pretend" }, { photos: ["pretend"] }, { photoGallery: [{ category: "personal" }] }]) {
    assert.throws(() => store.createProfile(account.id, input({ status: "active", ...forged }), "photo-forged-create", token), bad("unknown_fields", 400));
  }
  assert.equal(store.db.prepare("SELECT value FROM counters WHERE name='candidate'").get().value, beforeCounter);
  assert.equal(store.db.prepare("SELECT count(*) AS total FROM profiles").get().total, beforeProfiles);
  assert.equal(store.db.prepare("SELECT count(*) AS total FROM idempotency WHERE actor_id=?").get(account.id).total, 0);
  assert.equal(store.me(account.id).account.candidateId, null);
  const created = store.createProfile(account.id, input(), "photo-active-create", token).profile;
  assert.equal(created.status, "paused");
  assert.equal(created.primaryDemo, false);
  assert.equal(storedProfile(store, created.id).demoOnly, true, "development marker alone grants no portrait exception");
  assert.throws(() => store.updateProfile(account.id, created.id, { variant: 5, status: "active" }, token), bad("personal_photo_required"));
  for (const forged of [{ primaryDemo: true }, { demoOnly: true }, { primaryPhotoId: "pretend" }, { photos: ["pretend"] }]) {
    assert.throws(() => store.updateProfile(account.id, created.id, { ...forged, status: "active" }, token), bad("unknown_fields", 400));
  }
  assert.equal(storedProfile(store, created.id).status, "paused");
});

test("family photos cannot publish; a personal photo permits publication and an active profile retains one portrait", async t => {
  const { store, account, token } = setup(t);
  const id = store.createProfile(account.id, input(), "photo-workflow-create", token).profile.id;
  assert.throws(() => store.updateProfile(account.id, id, { status: "active" }, token), bad("personal_photo_required"));
  const family = store.storeMedia(token, id, "photo", await cleanProfilePhoto(fictionalPhoto(20)), { category: "family", caption: "Family photograph" }).photos[0];
  assert.throws(() => store.updateProfile(account.id, id, { status: "active" }, token), bad("personal_photo_required"));
  const personal = store.storeMedia(token, id, "photo", await cleanProfilePhoto(fictionalPhoto(40)), { category: "personal" }).photos.find(photo => photo.category === "personal");
  assert.equal(store.updateProfile(account.id, id, { status: "active" }, token).profile.status, "active");
  assert.throws(() => store.changeMedia(token, id, personal.id, { action: "remove" }), bad("personal_photo_required"));
  assert.equal(store.getProfile(account.id, id).profile.primaryPhotoId, personal.id);
  const second = store.storeMedia(token, id, "photo", await cleanProfilePhoto(fictionalPhoto(60))).photos.filter(photo => photo.category === "personal")[1];
  store.changeMedia(token, id, personal.id, { action: "remove" });
  assert.equal(store.getProfile(account.id, id).profile.primaryPhotoId, second.id);
  store.changeMedia(token, id, family.id, { action: "remove" });
  assert.throws(() => store.changeMedia(token, id, second.id, { action: "remove" }), bad("personal_photo_required"));
  store.updateProfile(account.id, id, { status: "paused" }, token);
  assert.deepEqual(store.changeMedia(token, id, second.id, { action: "remove" }).photos, []);
  assert.throws(() => store.updateProfile(account.id, id, { status: "active" }, token), bad("personal_photo_required"));
});

test("combined manager approval and publication rolls back when the personal photo is absent", async t => {
  const { store, account, token } = setup(t), helper = login(store, "+19995550882");
  const id = store.createProfile(account.id, input(), "photo-manager-create", token).profile.id;
  const grant = store.requestManager(helper.account.id, id, { relation: "mother", level: "reader" }).grant;
  const approve = { status: "approved", level: "full", publish: true };
  assert.throws(() => store.decideGrant(account.id, grant.id, approve, token), bad("personal_photo_required"));
  assert.deepEqual(store.listGrants(account.id).items.find(item => item.id === grant.id), grant);
  assert.equal(storedProfile(store, id).status, "paused");
  assert.equal(store.me(helper.account.id).membership, "setup");
  const photo = store.storeMedia(token, id, "photo", await cleanProfilePhoto(fictionalPhoto(20))).photos[0];
  assert.equal(store.decideGrant(account.id, grant.id, approve, token).grant.status, "approved");
  assert.equal(storedProfile(store, id).status, "active");
  assert.throws(() => store.changeMedia(helper.token, id, photo.id, { action: "remove" }), bad("personal_photo_required"));
  store.updateProfile(account.id, id, { status: "paused" }, token);
  assert.deepEqual(store.changeMedia(helper.token, id, photo.id, { action: "remove" }).photos, []);
  assert.equal(store.decideGrant(account.id, grant.id, { status: "approved", level: "reader" }, token).grant.status, "approved", "approval without publication can proceed for a draft");
});

test("only strict server-seeded illustration flags satisfy the preview exception and legacy text edits remain available", t => {
  const { store } = setup(t), seed = login(store, DEMO_MEMBERS.find(member => member.id === "aarav").phone);
  const id = "ISH-1001";
  assert.equal(storedProfile(store, id).primaryDemo, true);
  assert.equal(store.getProfile("aarav", id).profile.primaryDemo, true);
  store.updateProfile("aarav", id, { status: "paused" }, seed.token);
  assert.equal(store.updateProfile("aarav", id, { status: "active" }, seed.token).profile.status, "active");
  const legacy = storedProfile(store, id);
  legacy.primaryDemo = "true";
  store.db.prepare("UPDATE profiles SET data=? WHERE id=?").run(JSON.stringify(legacy), id);
  assert.equal(store.updateProfile("aarav", id, { about: "A legacy profile may still correct its information." }, seed.token).profile.status, "active");
  assert.equal(store.getProfile("aarav", id).profile.primaryDemo, false);
  assert.throws(() => store.updateProfile("aarav", id, { status: "active" }, seed.token), bad("personal_photo_required"));
  store.updateProfile("aarav", id, { status: "paused" }, seed.token);
  assert.equal(storedProfile(store, id).status, "paused");
});
