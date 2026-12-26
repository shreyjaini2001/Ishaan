import test from "node:test";
import assert from "node:assert/strict";
import { request as requestHttp } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suggestBiodataFields } from "./biodata-extraction.mjs";
import { createIshaanServer } from "./http.mjs";
import { DEMO_MEMBERS, SCHEMA_VERSION } from "./store.mjs";
import { fictionalBiodata, fictionalPhoto } from "./test-fixtures/media.mjs";

const route = (id = "ISH-1001") => `/api/profiles/${id}/media`;
const photo = (color) => ({ kind: "photo", data: fictionalPhoto(color).toString("base64") });
const pdf = (lines) => ({ kind: "biodata", data: fictionalBiodata(lines).toString("base64") });

async function setup(t, options = {}) {
  const api = createIshaanServer({ allowDevAuth: true, seed: true, ...options });
  const base = await api.listen(0);
  let running = true;
  const close = async () => {
    if (!running) return;
    running = false;
    await api.close();
  };
  t.after(close);
  const request = async (expectedStatus, token, method, path, body) => {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, expectedStatus, `${method} ${path}: ${JSON.stringify(data.error ?? {})}`);
    return { data, headers: response.headers };
  };
  const call = async (...args) => (await request(...args)).data;
  const login = async (person) => {
    const phone = DEMO_MEMBERS.find((member) => member.id === person)?.phone ?? person;
    const { challengeId, devCode } = await call(200, null, "POST", "/api/dev/otp/request", { phone });
    const { token } = await call(200, null, "POST", "/api/dev/otp/verify", { challengeId, code: devCode, name: "Fictional Media Tester" });
    assert.ok(token);
    return token;
  };
  return { api, base, call, request, login, close };
}

test("media reads follow current profile visibility, scoped IDs and bearer sessions", async (t) => {
  const { call, login, request } = await setup(t);
  const owner = await login("aarav"), member = await login("ananya");
  const reader = await login("rekha"), setupOnly = await login("+19995550781");
  await call(401, null, "GET", route());
  await call(403, setupOnly, "GET", route());

  const manifest = await call(201, owner, "POST", route(), photo());
  const [descriptor] = manifest.photos;
  const file = `${route()}/${descriptor.id}`;
  assert.equal(manifest.biodata, null);
  assert.deepEqual(Object.keys(descriptor).sort(), ["caption", "category", "id", "mimeType", "size", "uploadedAt"]);
  assert.equal(descriptor.category, "personal");
  assert.equal(descriptor.caption, "");
  assert.equal(descriptor.mimeType, "image/jpeg");
  assert.equal(new Date(descriptor.uploadedAt).toISOString(), descriptor.uploadedAt);
  const { biodataOptions, ...sharedManifest } = manifest;
  assert.deepEqual(biodataOptions, { uploaded: null, generated: null });
  assert.deepEqual(await call(200, member, "GET", route()), sharedManifest);
  const body = await request(200, member, "GET", file);
  assert.equal(body.headers.get("cache-control"), "no-store");
  assert.equal(body.headers.get("x-content-type-options"), "nosniff");
  const cleaned = Buffer.from(body.data.data, "base64");
  assert.equal(body.data.mimeType, "image/jpeg");
  assert.equal(cleaned.length, descriptor.size);
  assert.equal(cleaned.subarray(0, 2).toString("hex"), "ffd8");
  assert.ok(!cleaned.includes(Buffer.from("fictional-private-image-metadata")));

  const { profile } = await call(200, member, "GET", "/api/profiles/ISH-1001");
  assert.equal(profile.primaryPhotoId, descriptor.id);
  for (const key of ["media", "photos", "biodata", "data", "bytes"]) assert.equal(profile[key], undefined);
  await call(401, null, "GET", file);
  await call(404, member, "GET", `${route("ISH-1002")}/${descriptor.id}`);
  await call(404, member, "PATCH", `${route("ISH-1002")}/${descriptor.id}`, { action: "remove" });

  await call(200, owner, "PATCH", "/api/profiles/ISH-1001", { status: "paused" });
  await call(404, member, "GET", route());
  await call(404, member, "GET", file);
  await call(200, reader, "GET", file);
  await call(200, owner, "POST", "/api/grants/g2/decision", { status: "revoked", level: "reader" });
  await call(403, reader, "GET", file);
  await call(200, owner, "PATCH", "/api/profiles/ISH-1001", { status: "active" });
  await call(200, member, "GET", file);
  await call(200, member, "POST", "/api/auth/logout", {});
  await call(401, member, "GET", file);
});

test("media writes honor current role, and candidate controls sharing the original biodata", async (t) => {
  const { call, login } = await setup(t);
  const owner = await login("aarav"), manager = await login("suresh");
  const member = await login("ananya"), reader = await login("rekha");
  const first = await call(201, owner, "POST", route(), pdf());
  const file = `${route()}/${first.biodata.id}`;
  await call(403, member, "POST", route(), photo());
  await call(403, reader, "POST", route(), photo());
  const gallery = await call(201, manager, "POST", route(), photo());
  assert.strictEqual(gallery.photos.length, 1);
  await call(403, manager, "POST", route(), pdf(["Education: History"]));
  await call(403, manager, "PATCH", file, { action: "remove" });
  assert.equal((await call(200, member, "GET", file)).data, pdf().data);

  await call(200, owner, "POST", "/api/grants/g1/decision", { status: "approved", level: "restricted" });
  await call(403, manager, "POST", route(), photo(130));
  await call(403, manager, "PATCH", `${route()}/${gallery.photos[0].id}`, { action: "remove" });
  await call(200, manager, "GET", file);
  const { biodataOptions, ...sharedManifest } = await call(200, owner, "GET", route());
  assert.deepEqual(biodataOptions, { uploaded: first.biodata, generated: null });
  assert.equal(gallery.biodataOptions, undefined);
  assert.deepEqual(sharedManifest, gallery);
});

test("the gallery is ordered, bounded and durable, and replaced originals have no download route", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "ishaan-media-test-"));
  const dbPath = join(folder, "fictional.sqlite");
  let current;
  try {
    current = await setup(t, { dbPath });
    const { call, login } = current;
    const owner = await login("aarav");
    const first = await call(201, owner, "POST", route(), pdf());
    const replaced = `${route()}/${first.biodata.id}`;
    let gallery;
    for (const shade of [30, 65, 100, 135, 170]) gallery = await call(201, owner, "POST", route(), photo(shade));
    assert.equal(gallery.photos.length, 5);
    assert.equal(new Set(gallery.photos.map(({ id }) => id)).size, 5);
    assert.deepEqual(await call(201, owner, "POST", route(), photo(170)), gallery);
    assert.equal((await call(409, owner, "POST", route(), photo(195))).error.code, "photo_limit");
    assert.deepEqual(await call(200, owner, "GET", route()), gallery);
    const primary = gallery.photos[3];
    const reordered = await call(200, owner, "PATCH", `${route()}/${primary.id}`, { action: "makePrimary" });
    assert.equal(reordered.photos[0].id, primary.id);
    assert.equal((await call(200, owner, "GET", "/api/profiles/ISH-1001")).profile.primaryPhotoId, primary.id);

    const next = pdf(["Education: Music"]);
    const final = await call(201, owner, "POST", route(), next);
    assert.notEqual(final.biodata.id, first.biodata.id);
    assert.equal(final.biodata.size, Buffer.from(next.data, "base64").length);
    await call(404, owner, "GET", replaced);
    await current.close();
    current = await setup(t, { dbPath, seed: false });
    assert.deepEqual(await current.call(200, owner, "GET", route()), final);
    assert.deepEqual(await current.call(200, owner, "GET", `${route()}/${final.biodata.id}`), { mimeType: "application/pdf", data: next.data });
    await current.call(404, owner, "GET", replaced);
    const removed = await current.call(200, owner, "PATCH", `${route()}/${primary.id}`, { action: "remove" });
    assert.equal(removed.photos[0].id, reordered.photos[1].id);
    await current.call(404, owner, "GET", `${route()}/${primary.id}`);
    assert.equal((await current.call(200, owner, "PATCH", `${route()}/${final.biodata.id}`, { action: "remove" })).biodata, null);
    await current.call(404, owner, "GET", `${route()}/${final.biodata.id}`);
  } finally {
    await current?.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

test("schema two migrates with existing profiles, grants and bookmarks", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "ishaan-media-migration-"));
  const dbPath = join(folder, "fictional.sqlite");
  let current;
  try {
    current = await setup(t, { dbPath });
    const owner = await current.login("aarav");
    await current.call(200, owner, "POST", "/api/saved/ISH-1002", { saved: true });
    current.api.store.db.exec("DROP TABLE biodata_publications; DROP TABLE biodata_documents; DROP TABLE support_requests; DROP TABLE matchmaker_role_audit; DROP TABLE matchmaker_grants; DROP TABLE catalogue_decisions; DROP TABLE catalogue_submissions; DROP TABLE catalogue_reviewer_audit; DROP TABLE catalogue_reviewers; DROP TABLE parivaar_labels; DROP TABLE parivaar_entries; DROP TABLE ping_replies; DROP TABLE reply_threads; DROP TABLE notification_reads; DROP TABLE family_history; DROP TABLE family_confirmations; DROP TABLE family_relationships; DROP TABLE family_people; DROP TABLE profile_media; PRAGMA user_version=2;");
    await current.close();
    current = await setup(t, { dbPath, seed: false });
    assert.equal(current.api.store.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
    assert.equal((await current.call(200, owner, "GET", "/api/me")).represented[0].profile.id, "ISH-1001");
    assert.ok((await current.call(200, owner, "GET", "/api/grants")).items.some(({ id, status }) => id === "g1" && status === "approved"));
    assert.equal((await current.call(200, owner, "GET", "/api/saved")).items[0].id, "ISH-1002");
    assert.deepEqual(await current.call(200, owner, "GET", route()), { photos: [], biodata: null, biodataOptions: { uploaded: null, generated: null } });
    await current.call(201, owner, "POST", route(), photo());
  } finally {
    await current?.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

test("PDF suggestions require sign-in, suppress conflicts and sensitive fields, and never save a profile or file", async (t) => {
  const { api, call, login } = await setup(t, { seed: false });
  const actor = await login("+19995550781");
  const { data } = pdf([
    "Candidate name: Sample Candidate",
    "Date of birth: 1998-06-12",
    "Height: 165 cm",
    "Current city: Pune",
    "Education: Architecture",
    "Occupation: Designer",
    "Occupation: Teacher",
    "Mobile: +19995550787",
    "Income: 5000",
    "Complexion: Sample",
    "Weight: 62 kg",
    "Ishaan ID: ISH-123456",
    "Marital status: married",
  ]);
  await call(401, null, "POST", "/api/biodata/preview", { data });
  const result = await call(200, actor, "POST", "/api/biodata/preview", { data });
  assert.equal(result.status, "review");
  assert.deepEqual(Object.fromEntries(result.suggestions.map(({ field, value }) => [field, value])), {
    name: "Sample Candidate", dob: "1998-06-12", height: "165", city: "Pune", education: "Architecture",
  });
  assert.deepEqual(Object.keys(result).sort(), ["status", "suggestions"]);
  assert.deepEqual(await call(200, actor, "POST", "/api/biodata/preview", { data: pdf([]).data }), { status: "no_text", suggestions: [] });
  assert.deepEqual(await call(200, actor, "POST", "/api/biodata/preview", { data: pdf(["Weight: 62 kg"]).data }), { status: "no_fields", suggestions: [] });
  const { membership, represented } = await call(200, actor, "GET", "/api/me");
  assert.equal(membership, "setup");
  assert.deepEqual(represented, []);
  for (const table of ["profiles", "profile_media"]) assert.equal(api.store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0);
});

test("Hindi suggestions normalize explicit dates and heights without guessing which name or duplicate is intended", () => {
  const suggestions = suggestBiodataFields([
    "Name: Fictional Contact",
    "नाम: काल्पनिक संपर्क",
    "प्रत्याशी का नाम: काल्पनिक आवेदक",
    "जन्म तिथि: १७/०६/१९९८",
    "ऊँचाई: १६५.५ सेमी",
    "शहर: पुणे",
    "वर्तमान शहर: पुणे",
    "Occupation: Designer",
    "पद: अध्यापक",
    "Mobile: +19995550787",
    "ईमेल: fictional@example.invalid",
    "Age: 26",
    "Former WhatsApp ID: 00014",
  ]);
  assert.deepEqual(Object.fromEntries(suggestions.map(({ field, value }) => [field, value])), {
    name: "काल्पनिक आवेदक", dob: "1998-06-17", height: "165.5", city: "पुणे",
  });
  assert.deepEqual(suggestBiodataFields(["जन्म तिथि: ०६/०५/१९९८"]), []);
});

test("bad media and oversized images fail without disturbing existing files", async (t) => {
  const { call, login } = await setup(t);
  const owner = await login("aarav");
  const before = await call(201, owner, "POST", route(), pdf());
  const invalid = await call(400, owner, "POST", route(), { kind: "photo", data: "not-valid-base64" });
  assert.equal(invalid.error.code, "invalid_media_data");
  const oversized = Buffer.alloc(2 * 1024 * 1024 + 1).toString("base64");
  await call(413, owner, "POST", route(), { kind: "photo", data: oversized });
  const text = Buffer.from("fictional non-image").toString("base64");
  assert.equal((await call(415, owner, "POST", route(), { kind: "photo", data: text })).error.code, "invalid_photo");
  assert.equal((await call(415, owner, "POST", route(), { kind: "biodata", data: text })).error.code, "malformed_biodata");
  const truncated = Buffer.from("%PDF-1.4\nFictional incomplete file\n").toString("base64");
  assert.equal((await call(422, owner, "POST", route(), { kind: "biodata", data: truncated })).error.code, "malformed_biodata");
  assert.deepEqual(await call(200, owner, "GET", route()), before);
});

test("an upload rechecks the manager grant after receiving the body", async (t) => {
  const { api, base, call, login } = await setup(t);
  const owner = await login("aarav"), manager = await login("suresh");
  const body = JSON.stringify(photo());
  const accepted = new Promise((resolve) => api.server.prependOnceListener("request", resolve));
  let incoming;
  const response = new Promise((resolve, reject) => {
    incoming = requestHttp(base + route(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${manager}`,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body),
      },
    }, (result) => {
      result.resume();
      result.on("end", () => resolve(result.statusCode));
    });
    incoming.on("error", reject);
    incoming.write(body.slice(0, -1));
  });
  // Avoid leaving a partial test request open if a prior assertion fails.
  try {
    await accepted;
    await call(200, owner, "POST", "/api/grants/g1/decision", { status: "revoked", level: "full" });
    incoming.end(body.at(-1));
    assert.equal(await response, 403);
    assert.deepEqual(await call(200, owner, "GET", route()), { photos: [], biodata: null, biodataOptions: { uploaded: null, generated: null } });
  } finally {
    incoming.destroy();
    await response.catch(() => {});
  }
});
