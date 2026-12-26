import test from "node:test";
import assert from "node:assert/strict";
import { request as requestHttp } from "node:http";
import { createIshaanServer } from "./http.mjs";
import { DEMO_MEMBERS } from "./store.mjs";
import { fictionalPhoto } from "./test-fixtures/media.mjs";

const profilePath = "/api/profiles/ISH-1001";
const mediaPath = `${profilePath}/media`;
function login(store, id) {
  const challenge = store.requestOtp({ phone: DEMO_MEMBERS.find(member => member.id === id)?.phone ?? id });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional independent reviewer" });
}
async function setup(t, options = {}) {
  const api = createIshaanServer({ allowDevAuth: true, seed: true, ...options });
  const base = await api.listen(0); t.after(() => api.close());
  const call = async (token, method, path, body, headers = {}) => {
    const response = await fetch(base + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    assert.equal(response.headers.get("cache-control"), "no-store");
    return { status: response.status, body: await response.json() };
  };
  return { api, base, call };
}
const photo = (category = "family", color = 25, caption = "Family caption") => ({ kind: "photo", category, caption, data: fictionalPhoto(color).toString("base64") });
const details = () => ({
  nameHi: "काल्पनिक सदस्य",
  birthDetails: { timeStatus: "approximate", time: "06:30", place: "Fictional birth city" },
  communityDetails: { sect: "other", sectOther: "Member described practice", gotra: "Member entered lineage" },
  educationHistory: [{ id: "education-1", qualification: "Architecture", institution: "Example institute", year: "2020" }],
  addresses: [{ id: "address-1", purpose: "family", line1: "Fictional street", city: "Pune", country: "India", pin: "411001" }],
  relatives: [{ id: "relative-1", relation: "mausi", name: "Fictional Relative", spouseName: "Fictional Spouse", livingStatus: "unknown" }],
});
const rows = (store, table) => store.db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();

test("member-entered relatives and addresses persist without creating graph identities, authority or notifications", async t => {
  const { api, call } = await setup(t), owner = login(api.store, "aarav"), manager = login(api.store, "suresh");
  const tables = ["family_people", "family_relationships", "family_confirmations", "family_history", "accounts", "grants", "notification_reads"];
  const before = Object.fromEntries(tables.map(table => [table, rows(api.store, table)]));
  const saved = await call(owner.token, "PATCH", profilePath, details());
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.profile.relatives[0].spouseName, "Fictional Spouse");
  const changed = await call(manager.token, "PATCH", profilePath, { birthDetails: { place: "Another fictional city" }, communityDetails: { gotra: "" } });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.profile.birthDetails.time, "06:30");
  assert.equal(changed.body.profile.communityDetails.sectOther, "Member described practice");
  assert.deepEqual(changed.body.profile.educationHistory, saved.body.profile.educationHistory);
  const cleared = await call(owner.token, "PATCH", profilePath, { birthDetails: { timeStatus: "unknown" }, communityDetails: { sect: "digambar" }, relatives: [] });
  assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
  assert.equal(cleared.body.profile.birthDetails.time, "");
  assert.equal(cleared.body.profile.communityDetails.sectOther, "");
  assert.deepEqual(cleared.body.profile.relatives, []);
  assert.deepEqual(cleared.body.profile.addresses, saved.body.profile.addresses);
  for (const table of tables) assert.deepEqual(rows(api.store, table), before[table], `${table} must not change from optional descriptions`);
});

test("malformed optional details and authority-shaped fields reject atomically over HTTP", async t => {
  const { api, call } = await setup(t), owner = login(api.store, "aarav");
  const initial = await call(owner.token, "PATCH", profilePath, details()); assert.equal(initial.status, 200);
  const source = details();
  const malformed = [
    { relatives: [{ ...source.relatives[0], candidateId: "ISH-1002", confirmed: true }] },
    { relatives: [{ ...source.relatives[0], accountId: "ananya", level: "full" }] },
    { relatives: [{ ...source.relatives[0], name: "Person\u202ename" }] },
    { relatives: [source.relatives[0], source.relatives[0]] },
    { relatives: Array.from({ length: 31 }, (_, i) => ({ ...source.relatives[0], id: `relative-${i}` })) },
    { relatives: [{ ...source.relatives[0], relation: "other", relationDetails: "" }] },
    { addresses: [{ ...source.addresses[0], pin: "41101", country: "भारत" }] },
    { addresses: [{ ...source.addresses[0], ownerId: "ananya" }] },
    { addresses: Array.from({ length: 6 }, (_, i) => ({ ...source.addresses[0], id: `address-${i}` })) },
    { educationHistory: Array.from({ length: 11 }, (_, i) => ({ ...source.educationHistory[0], id: `education-${i}` })) },
    { educationHistory: [{ ...source.educationHistory[0], qualification: "", year: "2020" }] },
    { birthDetails: { timeStatus: "known", time: "24:00" } },
    { birthDetails: { timeStatus: "known", time: "" } },
    { nameHi: "Hidden\u0000text" }, { motherHi: "Hidden\ud800" },
    JSON.parse('{"communityDetails":{"__proto__":{"approved":true}}}'),
    { photoGallery: [{ id: "forged", uri: "https://example.invalid/private.jpg", category: "family" }] },
  ];
  const before = api.store.db.prepare("SELECT data,updated_at FROM profiles WHERE id='ISH-1001'").get();
  for (const [index, body] of malformed.entries()) {
    const rejected = await call(owner.token, "PATCH", profilePath, { about: "Must never commit", ...body });
    assert.equal(rejected.status, 400, `Case ${index}: ${JSON.stringify(rejected.body)}`);
    assert.deepEqual(api.store.db.prepare("SELECT data,updated_at FROM profiles WHERE id='ISH-1001'").get(), before);
  }
});

test("legacy detail projections strip hidden authority values across detail, discovery and represented views", async t => {
  const { api, call } = await setup(t), owner = login(api.store, "aarav"), viewer = login(api.store, "ananya");
  const row = api.store.db.prepare("SELECT data FROM profiles WHERE id='ISH-1001'").get();
  const profile = { ...JSON.parse(row.data), ...details() };
  profile.nameHi = { token: "fictional-secret-marker" };
  profile.birthDetails.internal = "fictional-secret-marker";
  profile.communityDetails.identityConfirmed = "fictional-secret-marker";
  profile.relatives[0].accountId = "fictional-secret-marker";
  profile.relatives.push({ id: "invalid", name: "fictional-secret-marker", relation: "forged" });
  profile.addresses[0].privateNote = "fictional-secret-marker";
  api.store.db.prepare("UPDATE profiles SET data=? WHERE id='ISH-1001'").run(JSON.stringify(profile));
  for (const [token, path] of [[owner.token, profilePath], [owner.token, "/api/me"], [viewer.token, profilePath], [viewer.token, "/api/profiles"]]) {
    const response = await call(token, "GET", path); assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.ok(!JSON.stringify(response.body).includes("fictional-secret-marker"), `${path} must project nested data safely`);
  }
  const projected = (await call(viewer.token, "GET", profilePath)).body.profile;
  assert.equal(projected.relatives.length, 1);
  assert.equal(projected.relatives[0].name, "Fictional Relative");
});

test("paused profiles and revoked grants hide family captions and bytes while unrelated IDs remain scoped", async t => {
  const { api, call } = await setup(t), owner = login(api.store, "aarav"), manager = login(api.store, "suresh"), viewer = login(api.store, "ananya");
  const uploaded = await call(owner.token, "POST", mediaPath, photo()); assert.equal(uploaded.status, 201);
  const file = uploaded.body.photos[0], filePath = `${mediaPath}/${file.id}`;
  assert.deepEqual(Object.keys(file).sort(), ["caption", "category", "id", "mimeType", "size", "uploadedAt"]);
  assert.equal((await call(viewer.token, "GET", `/api/profiles/ISH-1002/media/${file.id}`)).status, 404);
  assert.equal((await call(owner.token, "PATCH", profilePath, { status: "paused" })).status, 200);
  for (const path of [mediaPath, filePath, profilePath]) assert.equal((await call(viewer.token, "GET", path)).status, 404);
  assert.equal((await call(manager.token, "GET", mediaPath)).status, 200);
  api.store.decideGrant("aarav", "g1", { status: "revoked", level: "full" });
  for (const path of [mediaPath, filePath, profilePath]) assert.equal((await call(manager.token, "GET", path)).status, 403);
  assert.deepEqual((await call(owner.token, "GET", mediaPath)).body, uploaded.body);
});

test("staff roles, reader and restricted managers cannot change caption or order", async t => {
  const { api, call } = await setup(t), owner = login(api.store, "aarav");
  const actors = [login(api.store, "rekha"), login(api.store, "suresh"), login(api.store, "kavya")];
  api.store.decideGrant("aarav", "g1", { status: "approved", level: "restricted" });
  api.store.staff.setMatchmaker("kavya", true); api.store.catalogue.setReviewer("kavya", true);
  const initial = await call(owner.token, "POST", mediaPath, photo()); assert.equal(initial.status, 201);
  const filePath = `${mediaPath}/${initial.body.photos[0].id}`;
  for (const actor of actors) for (const patch of [{ action: "caption", caption: "Forbidden" }, { action: "move", direction: "earlier" }, { action: "remove" }]) {
    assert.equal((await call(actor.token, "PATCH", filePath, patch)).status, 403);
  }
  assert.deepEqual((await call(owner.token, "GET", mediaPath)).body, initial.body);
});

test("caption codepoint bounds accept Hindi joiners and emoji but reject invisible and unpaired data atomically", async t => {
  const { api, call } = await setup(t), owner = login(api.store, "aarav");
  const initial = await call(owner.token, "POST", mediaPath, photo()); assert.equal(initial.status, 201);
  const filePath = `${mediaPath}/${initial.body.photos[0].id}`;
  for (const caption of ["👨".repeat(160), "क्\u200dष", "क्\u200cष", "e\u0301"]) {
    const changed = await call(owner.token, "PATCH", filePath, { action: "caption", caption });
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    assert.equal(changed.body.photos[0].caption, caption.normalize("NFC"));
  }
  const before = (await call(owner.token, "GET", mediaPath)).body;
  for (const caption of ["👨".repeat(161), "line\nline", "text\u202e", "text\u2066", "text\u200b", "text\ud800", {}, null]) {
    assert.equal((await call(owner.token, "PATCH", filePath, { action: "caption", caption })).status, 400);
  }
  assert.deepEqual((await call(owner.token, "GET", mediaPath)).body, before);
});

test("a grant revoked after image authorization cannot commit after asynchronous image decoding", async t => {
  const { api, call } = await setup(t), owner = login(api.store, "aarav"), manager = login(api.store, "suresh");
  const authorize = api.store.authorizeMediaEdit.bind(api.store); let checks = 0;
  api.store.authorizeMediaEdit = (...args) => {
    const result = authorize(...args);
    // The second check is after body parsing; decoding then awaits sharp before storage.
    if (args[0] === "suresh" && ++checks === 2) api.store.decideGrant("aarav", "g1", { status: "revoked", level: "full" });
    return result;
  };
  const result = await call(manager.token, "POST", mediaPath, photo());
  assert.equal(result.status, 403, JSON.stringify(result.body));
  assert.equal(checks, 2);
  assert.deepEqual((await call(owner.token, "GET", mediaPath)).body, { photos: [], biodata: null, biodataOptions: { uploaded: null, generated: null } });
});

test("a session expiring during a caption request cannot change metadata", async t => {
  let now = Date.UTC(2026, 11, 20);
  const { api, base, call } = await setup(t, { now: () => now }), owner = login(api.store, "aarav");
  const initial = await call(owner.token, "POST", mediaPath, photo()); assert.equal(initial.status, 201);
  const filePath = `${mediaPath}/${initial.body.photos[0].id}`, body = Buffer.from(JSON.stringify({ action: "caption", caption: "Expired change" }));
  const accepted = new Promise(resolve => api.server.prependOnceListener("request", resolve));
  let outgoing;
  const pending = new Promise((resolve, reject) => {
    outgoing = requestHttp(base + filePath, { method: "PATCH", headers: { Authorization: `Bearer ${owner.token}`, "Content-Type": "application/json", "Content-Length": body.length } }, response => { response.resume(); response.once("end", () => resolve(response.statusCode)); });
    outgoing.once("error", reject); outgoing.write(body.subarray(0, 1));
  });
  try {
    await accepted; now = owner.expiresAt; outgoing.end(body.subarray(1));
    assert.equal(await pending, 401);
    const fresh = login(api.store, "aarav");
    assert.deepEqual((await call(fresh.token, "GET", mediaPath)).body, initial.body);
  } finally { outgoing.destroy(); await pending.catch(() => {}); }
});

const candidate = (status = "paused") => ({
  name: "Fictional New Candidate", dob: "1998-06-12", gender: "female", marital: "never", city: "Pune", education: "Graduate", work: "unknown", status,
  contacts: [{ name: "Fictional Contact", relation: "self", phone: "+19995550921", whatsapp: false, preferred: true }],
});
async function newCandidate(api, call) {
  const owner = login(api.store, "+19995550921");
  const created = await call(owner.token, "POST", "/api/profiles", candidate(), { "Idempotency-Key": "independent_candidate_create" });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  return { owner, path: `/api/profiles/${created.body.profile.id}`, id: created.body.profile.id };
}

test("fresh candidates cannot create active profiles or forge trusted preview-photo metadata", async t => {
  const { api, call } = await setup(t), owner = login(api.store, "+19995550921");
  const before = rows(api.store, "profiles");
  const result = await call(owner.token, "POST", "/api/profiles", candidate("active"), { "Idempotency-Key": "independent_active_create" });
  assert.equal(result.status, 409, JSON.stringify(result));
  assert.equal(result.body.error.code, "personal_photo_required");
  assert.deepEqual(rows(api.store, "profiles"), before);
  const forged = [{ primaryDemo: true }, { demoOnly: true }, { primaryPhotoId: "fictional-file" }, { photos: ["https://example.invalid/photo.jpg"] }, { photoGallery: [{ category: "personal" }] }];
  for (const [index, fields] of forged.entries()) {
    const denied = await call(owner.token, "POST", "/api/profiles", { ...candidate("active"), ...fields }, { "Idempotency-Key": `independent_forged_create_${index}` });
    assert.equal(denied.status, 400, JSON.stringify(denied.body));
    assert.equal(denied.body.error.code, "unknown_fields");
  }
  assert.deepEqual(rows(api.store, "profiles"), before);
  assert.equal((await call(owner.token, "GET", "/api/me")).body.represented.length, 0);
});

test("family-only galleries cannot activate through profile updates or approval-and-publish, and rejected approvals roll back", async t => {
  const { api, call } = await setup(t), { owner, path, id } = await newCandidate(api, call);
  const family = await call(owner.token, "POST", `${path}/media`, photo()); assert.equal(family.status, 201);
  const pendingManager = login(api.store, "+19995550922");
  const requested = await call(pendingManager.token, "POST", `${path}/manager-requests`, { relation: "mother", level: "full" });
  assert.equal(requested.status, 201, JSON.stringify(requested.body));
  const grantPath = `/api/grants/${requested.body.grant.id}/decision`;
  for (const fields of [{ status: "active" }, { status: "active", variant: 3 }]) {
    const denied = await call(owner.token, "PATCH", path, fields);
    assert.equal(denied.status, 409, JSON.stringify(denied));
    assert.equal(denied.body.error.code, "personal_photo_required");
  }
  const deniedApproval = await call(owner.token, "POST", grantPath, { status: "approved", level: "full", publish: true });
  assert.equal(deniedApproval.status, 409, JSON.stringify(deniedApproval));
  assert.equal(deniedApproval.body.error.code, "personal_photo_required");
  assert.equal(api.store.db.prepare("SELECT status FROM grants WHERE id=?").get(requested.body.grant.id).status, "pending");
  assert.equal(api.store.db.prepare("SELECT status FROM profiles WHERE id=?").get(id).status, "paused");
  assert.equal((await call(pendingManager.token, "GET", "/api/me")).body.represented.length, 0);
  const personal = await call(owner.token, "POST", `${path}/media`, photo("personal", 75, "Candidate portrait")); assert.equal(personal.status, 201);
  const approved = await call(owner.token, "POST", grantPath, { status: "approved", level: "full", publish: true });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  const published = (await call(owner.token, "GET", path)).body.profile;
  assert.equal(published.status, "active");
  assert.equal(published.primaryPhotoId, personal.body.photos.find(item => item.category === "personal").id);
});

test("active candidate and full manager cannot remove the final personal image while family photos remain", async t => {
  const { api, call } = await setup(t), { owner, path } = await newCandidate(api, call);
  const manager = login(api.store, "+19995550922");
  await call(owner.token, "POST", `${path}/media`, photo());
  const first = await call(owner.token, "POST", `${path}/media`, photo("personal", 75)); assert.equal(first.status, 201);
  const second = await call(owner.token, "POST", `${path}/media`, photo("personal", 125)); assert.equal(second.status, 201);
  const requested = await call(manager.token, "POST", `${path}/manager-requests`, { relation: "father", level: "full" }); assert.equal(requested.status, 201);
  assert.equal((await call(owner.token, "POST", `/api/grants/${requested.body.grant.id}/decision`, { status: "approved", level: "full", publish: true })).status, 200);
  const personal = second.body.photos.filter(item => item.category === "personal");
  assert.equal((await call(manager.token, "PATCH", `${path}/media/${personal[0].id}`, { action: "remove" })).status, 200);
  const before = (await call(owner.token, "GET", `${path}/media`)).body;
  for (const token of [owner.token, manager.token]) {
    const denied = await call(token, "PATCH", `${path}/media/${personal[1].id}`, { action: "remove" });
    assert.equal(denied.status, 409, JSON.stringify(denied));
    assert.equal(denied.body.error.code, "personal_photo_required");
    assert.deepEqual((await call(owner.token, "GET", `${path}/media`)).body, before);
  }
  assert.equal((await call(owner.token, "PATCH", path, { status: "paused" })).status, 200);
  assert.equal((await call(manager.token, "PATCH", `${path}/media/${personal[1].id}`, { action: "remove" })).status, 200);
  const final = (await call(owner.token, "GET", `${path}/media`)).body;
  assert.equal(final.photos.length, 1); assert.equal(final.photos[0].category, "family");
  assert.equal((await call(owner.token, "GET", path)).body.profile.primaryPhotoId, undefined);
});

test("approval-and-publish rechecks a candidate session after a delayed body and commits neither action when expired", async t => {
  let now = Date.UTC(2026, 11, 20);
  const { api, base, call } = await setup(t, { now: () => now }), { owner, path, id } = await newCandidate(api, call);
  const manager = login(api.store, "+19995550922");
  assert.equal((await call(owner.token, "POST", `${path}/media`, photo("personal", 75))).status, 201);
  const requested = await call(manager.token, "POST", `${path}/manager-requests`, { relation: "mother", level: "full" }); assert.equal(requested.status, 201);
  const grantId = requested.body.grant.id, grantPath = `/api/grants/${grantId}/decision`;
  const body = Buffer.from(JSON.stringify({ status: "approved", level: "full", publish: true }));
  const accepted = new Promise(resolve => api.server.prependOnceListener("request", resolve));
  let outgoing;
  const pending = new Promise((resolve, reject) => {
    outgoing = requestHttp(base + grantPath, { method: "POST", headers: { Authorization: `Bearer ${owner.token}`, "Content-Type": "application/json", "Content-Length": body.length } }, response => { response.resume(); response.once("end", () => resolve(response.statusCode)); });
    outgoing.once("error", reject); outgoing.write(body.subarray(0, 1));
  });
  try {
    await accepted; now = owner.expiresAt; outgoing.end(body.subarray(1));
    assert.equal(await pending, 401);
    assert.equal(api.store.db.prepare("SELECT status FROM grants WHERE id=?").get(grantId).status, "pending");
    assert.equal(api.store.db.prepare("SELECT status FROM profiles WHERE id=?").get(id).status, "paused");
  } finally { outgoing.destroy(); await pending.catch(() => {}); }
});
