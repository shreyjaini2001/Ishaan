import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IshaanStore, SCHEMA_VERSION } from "./store.mjs";
import { profilePayload } from "../src/connected-session.mjs";
import { emptyProfileExtras } from "../src/profile-extras.mjs";

const extras = () => ({
  socialLinks: { linkedin: "https://linkedin.com/in/example-person/?trk=test", instagram: "https://instagram.com/example.profile/", facebook: "https://m.facebook.com/profile.php?id=123456&ref=test" },
  parentWork: { father: { type: "retired", role: "Example teacher", organization: "Fictional school" }, mother: { type: "homemaker", role: "", organization: "" } },
  familyBusiness: { status: "yes", name: "Example family business", details: "Fictional workshop\r\nIllustrative example only." },
});
const bad = code => error => error?.code === code;

test("optional extras persist without a schema change and nested edits survive a restart", () => {
  const directory = mkdtempSync(join(tmpdir(), "ishaan-extras-")), dbPath = join(directory, "profiles.sqlite");
  let store;
  try {
    store = new IshaanStore({ dbPath, allowDevAuth: true, seed: true });
    assert.equal(store.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
    const first = store.updateProfile("aarav", "ISH-1001", extras()).profile;
    assert.equal(first.socialLinks.linkedin, "https://www.linkedin.com/in/example-person");
    assert.equal(first.socialLinks.facebook, "https://www.facebook.com/profile.php?id=123456");
    const changed = store.updateProfile("suresh", first.id, { parentWork: { father: { role: "Example principal" } }, socialLinks: { instagram: "" } }).profile;
    assert.equal(changed.parentWork.father.organization, "Fictional school");
    assert.deepEqual(changed.parentWork.mother, first.parentWork.mother);
    assert.deepEqual(changed.familyBusiness, first.familyBusiness);
    assert.equal(changed.socialLinks.linkedin, first.socialLinks.linkedin);
    assert.equal(changed.socialLinks.instagram, "");
    store.close(); store = null;
    store = new IshaanStore({ dbPath, allowDevAuth: true });
    assert.deepEqual(store.getProfile("aarav", first.id).profile, changed);
    assert.equal(store.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
    const cleared = store.updateProfile("aarav", first.id, { familyBusiness: { status: "unknown" } }).profile;
    assert.deepEqual(cleared.familyBusiness, { status: "unknown", name: "", details: "" });
    assert.equal(cleared.work, first.work);
    assert.equal(cleared.company, first.company);
  } finally { store?.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("new candidate profile creation validates optional details within the existing retry transaction", () => {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  try {
    const challenge = store.requestOtp({ phone: "+19995550801" });
    const account = store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional new candidate" }).account;
    const draft = profilePayload({ ...store.getProfile("aarav", "ISH-1001").profile, ...extras(), name: "Fictional new candidate" });
    const created = store.createProfile(account.id, draft, "extras-create-retry");
    assert.equal(created.profile.status, "paused");
    assert.equal(created.profile.parentWork.father.type, "retired");
    assert.equal(created.profile.familyBusiness.status, "yes");
    assert.deepEqual(store.createProfile(account.id, draft, "extras-create-retry"), created);
    assert.equal(store.me(account.id).represented.length, 1);
    assert.throws(() => store.createProfile(account.id, { ...draft, socialLinks: { linkedin: "https://linkedin.com/in/different-profile" } }, "extras-create-retry"), bad("idempotency_conflict"));
  } finally { store.close(); }
});

test("public reads sanitize malformed legacy extras one field at a time without exposing raw unsafe URLs", () => {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  try {
    assert.deepEqual(Object.fromEntries(Object.keys(emptyProfileExtras()).map(key => [key, store.getProfile("aarav", "ISH-1001").profile[key]])), emptyProfileExtras());
    const row = store.db.prepare("SELECT data FROM profiles WHERE id='ISH-1001'").get();
    const source = JSON.parse(row.data);
    source.socialLinks = { linkedin: "javascript:unsafe()", instagram: "https://instagram.com/example.profile", facebook: { url: "https://facebook.com/example" }, actorId: "unrelated-account" };
    source.parentWork = { father: { type: "unknown-type", role: "Example teacher", organization: "Bad\u202e label", permissions: "full" }, mother: [] };
    source.familyBusiness = { status: "no", name: "Hidden old name", details: "Hidden old details" };
    store.db.prepare("UPDATE profiles SET data=? WHERE id='ISH-1001'").run(JSON.stringify(source));
    const projection = store.getProfile("ananya", source.id).profile;
    assert.deepEqual(projection.socialLinks, { linkedin: "", instagram: "https://www.instagram.com/example.profile", facebook: "" });
    assert.deepEqual(projection.parentWork.father, { type: "", role: "Example teacher", organization: "" });
    assert.deepEqual(projection.parentWork.mother, { type: "", role: "", organization: "" });
    assert.deepEqual(projection.familyBusiness, { status: "no", name: "", details: "" });
    assert.ok(!JSON.stringify(store.listProfiles("ananya")).includes("javascript:unsafe"));
    assert.ok(!JSON.stringify(projection).includes("unrelated-account"));
    assert.ok(!JSON.stringify(projection).includes("Hidden old"));
    // Reading is projection-only; it does not silently rewrite source JSON.
    assert.equal(JSON.parse(store.db.prepare("SELECT data FROM profiles WHERE id=?").get(source.id).data).socialLinks.linkedin, "javascript:unsafe()");
  } finally { store.close(); }
});

test("invalid nested optional fields reject the complete update without changing valid profile data", () => {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  try {
    const original = store.updateProfile("aarav", "ISH-1001", extras()).profile;
    assert.throws(() => store.updateProfile("aarav", original.id, { name: "Should not persist", socialLinks: { linkedin: "https://linkedin.com:443/in/example" } }), error => error.code === "validation" && error.fields.includes("socialLinks.linkedin"));
    assert.throws(() => store.updateProfile("aarav", original.id, { parentWork: { mother: { organization: "New business", actorId: "aarav" } } }), bad("validation"));
    assert.throws(() => store.updateProfile("aarav", original.id, { familyBusiness: { status: "yes", details: "x".repeat(501) } }), bad("validation"));
    assert.deepEqual(store.getProfile("aarav", original.id).profile, original);
  } finally { store.close(); }
});
