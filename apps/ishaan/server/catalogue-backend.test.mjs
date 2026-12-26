import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IshaanStore, SCHEMA_VERSION } from "./store.mjs";
import { runCatalogueAdmin } from "./catalogue-admin.mjs";

const error = code => value => value?.code === code;
const login = (store, phone = "+19995550101") => {
  const challenge = store.requestOtp({ phone });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional member" });
};
const drops = `DROP TABLE biodata_publications; DROP TABLE biodata_documents; DROP TABLE support_requests; DROP TABLE matchmaker_role_audit; DROP TABLE matchmaker_grants; DROP TABLE catalogue_decisions; DROP TABLE catalogue_submissions; DROP TABLE catalogue_reviewer_audit; DROP TABLE catalogue_reviewers; DROP TABLE parivaar_labels; DROP TABLE parivaar_entries;`;

test("schema six migration backfills only exact names and preserves unknown branches and profile data", () => {
  const dir = mkdtempSync(join(tmpdir(), "ishaan-catalogue-")), dbPath = join(dir, "catalogue.sqlite");
  let store;
  try {
    store = new IshaanStore({ dbPath, allowDevAuth: true, seed: true });
    const old = JSON.parse(store.db.prepare("SELECT data FROM profiles WHERE id='ISH-1001'").get().data);
    delete old.familyIds;
    old.branches = { dada: " बरसलाय ", dadi: "Sattu", nana: "Satu", nani: "Unreviewed legacy family" };
    old.family = " बरसलाय ";
    store.db.prepare("UPDATE profiles SET data=? WHERE id=?").run(JSON.stringify(old), old.id);
    store.db.exec(`${drops} PRAGMA user_version=6;`);
    store.close();
    store = new IshaanStore({ dbPath, allowDevAuth: true });
    assert.equal(store.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
    const current = store.getProfile("aarav", old.id).profile;
    assert.deepEqual(current.familyIds, { dada: "parivaar-baraslay", dadi: "parivaar-sattu", nana: null, nani: null });
    assert.deepEqual(current.branches, { dada: "Baraslay", dadi: "Sattu", nana: "Satu", nani: "Unreviewed legacy family" });
    assert.equal(current.family, "Baraslay");
    for (const field of ["id", "name", "dob", "status", "contacts", "formerId"]) assert.deepEqual(current[field], old[field]);
    assert.equal(store.catalogue.entries().length, 4);
    assert.equal(store.me("aarav").catalogueReviewer, false);
  } finally { store?.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("approved entries and aliases survive restart; retries keep one decision and no repeated effects", () => {
  const dir = mkdtempSync(join(tmpdir(), "ishaan-catalogue-")), dbPath = join(dir, "catalogue.sqlite");
  let store;
  try {
    store = new IshaanStore({ dbPath, allowDevAuth: true, seed: true });
    const candidate = login(store), reviewer = login(store, "+19995550102");
    store.catalogue.setReviewer(reviewer.account.id, true);
    const submission = store.catalogue.submit(candidate.token, { name: "Madhuban", nameHi: "मधुबन", context: "Fictional example origin", note: "Please review this example." }, "catalogue-create-one").submission;
    const approval = { action: "create", note: "Reviewed spelling and context." };
    const first = store.catalogue.decide(reviewer.token, submission.id, approval, "catalogue-review-one");
    const entryId = first.submission.decision.entryId;
    assert.ok(entryId.startsWith("parivaar-"));
    assert.equal(first.submission.status, "approved");
    assert.deepEqual(store.catalogue.decide(reviewer.token, submission.id, approval, "catalogue-review-one"), first);
    assert.throws(() => store.catalogue.decide(reviewer.token, submission.id, approval, "catalogue-review-two"), error("catalogue_already_reviewed"));
    const alias = store.catalogue.submit(candidate.token, { name: "Madhubaan", targetEntryId: entryId }, "catalogue-alias-one").submission;
    store.catalogue.decide(reviewer.token, alias.id, { action: "alias", entryId, note: "Owner-confirmed variant spelling." }, "catalogue-review-three");
    store.close();
    store = new IshaanStore({ dbPath, allowDevAuth: true });
    const entry = store.catalogue.list(candidate.token).items.find(item => item.id === entryId);
    assert.equal(entry.name, "Madhuban");
    assert.equal(entry.nameHi, "मधुबन");
    assert.deepEqual(entry.aliases, ["Madhubaan"]);
    assert.equal(store.catalogue.submissions(candidate.token).total, 2);
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM catalogue_decisions").get().n, 2);
    assert.deepEqual(store.catalogue.decide(reviewer.token, submission.id, approval, "catalogue-review-one"), first);
    store.catalogue.setReviewer(reviewer.account.id, false);
    assert.throws(() => store.catalogue.decide(reviewer.token, submission.id, approval, "catalogue-review-one"), error("permission"));
  } finally { store?.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("review collisions roll back the catalogue and leave the submission pending", () => {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  try {
    const member = login(store), reviewer = login(store, "+19995550102");
    store.catalogue.setReviewer(reviewer.account.id, true);
    const submission = store.catalogue.submit(member.token, { name: "Example North" }, "catalogue-collision-submit").submission;
    assert.throws(() => store.catalogue.decide(reviewer.token, submission.id, { action: "create", name: "Sattu", note: "Try existing name." }, "catalogue-collision-review"), error("catalogue_name_exists"));
    assert.equal(store.catalogue.entries().length, 4);
    assert.equal(store.catalogue.submissions(member.token).items[0].status, "pending");
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM catalogue_decisions").get().n, 0);
    store.catalogue.decide(reviewer.token, submission.id, { action: "reject", note: "Insufficient context for approval." }, "catalogue-collision-reject");
    assert.equal(store.catalogue.submissions(member.token).items[0].status, "rejected");
    assert.equal(store.catalogue.entries().length, 4);
  } finally { store.close(); }
});

test("explicit family IDs stay canonical, legacy exact labels resolve, and unreviewed values never auto-map later", () => {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  try {
    const member = login(store), reviewer = login(store, "+19995550102");
    store.catalogue.setReviewer(reviewer.account.id, true);
    let profile = store.updateProfile("aarav", "ISH-1001", { family: "Wrong text", familyIds: { dada: "parivaar-sattu" } }).profile;
    assert.equal(profile.family, "Sattu");
    assert.equal(profile.branches.dada, "Sattu");
    assert.equal(profile.familyIds.dada, "parivaar-sattu");
    assert.throws(() => store.updateProfile("aarav", profile.id, { familyIds: { dada: "does-not-exist" } }), error("validation"));
    profile = store.updateProfile("aarav", profile.id, { family: " बलखड़ " }).profile;
    assert.equal(profile.family, "Balkhad");
    assert.equal(profile.familyIds.dada, "parivaar-balkhad");
    profile = store.updateProfile("aarav", profile.id, { family: "Madhuban" }).profile;
    assert.equal(profile.familyIds.dada, null);
    const request = store.catalogue.submit(member.token, { name: "Madhuban" }, "catalogue-unlinked-submit").submission;
    const approved = store.catalogue.decide(reviewer.token, request.id, { action: "create", note: "Reviewed this fictional name." }, "catalogue-unlinked-review");
    assert.equal(store.getProfile("aarav", profile.id).profile.familyIds.dada, null);
    assert.equal(store.updateProfile("aarav", profile.id, { about: "Unrelated update" }).profile.familyIds.dada, null);
    profile = store.updateProfile("aarav", profile.id, { familyIds: { dada: approved.submission.decision.entryId } }).profile;
    assert.equal(profile.familyIds.dada, approved.submission.decision.entryId);
  } finally { store.close(); }
});

test("local role command requires explicit development flag, existing identity, and never grants by default", () => {
  const dir = mkdtempSync(join(tmpdir(), "ishaan-catalogue-")), dbPath = join(dir, "catalogue.sqlite");
  let store;
  try {
    store = new IshaanStore({ dbPath, allowDevAuth: true, seed: true });
    store.close(); store = null;
    const command = args => runCatalogueAdmin(["--db", dbPath, ...args]);
    assert.throws(() => command(["grant", "aarav"]), /Usage:/);
    assert.throws(() => command(["--dev-auth", "grant", "missing-account"]), error("authentication_required"));
    assert.deepEqual(command(["--dev-auth", "grant", "aarav"]), { changed: true });
    store = new IshaanStore({ dbPath });
    assert.equal(store.me("aarav").catalogueReviewer, true);
    assert.equal(store.me("ananya").catalogueReviewer, false);
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM catalogue_reviewer_audit").get().n, 1);
    store.close(); store = null;
    assert.deepEqual(command(["--dev-auth", "revoke", "aarav"]), { changed: true });
    store = new IshaanStore({ dbPath });
    assert.equal(store.me("aarav").catalogueReviewer, false);
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM catalogue_reviewer_audit").get().n, 2);
  } finally { store?.close(); rmSync(dir, { recursive: true, force: true }); }
});
