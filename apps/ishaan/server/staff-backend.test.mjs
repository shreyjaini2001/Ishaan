import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IshaanStore, SCHEMA_VERSION } from "./store.mjs";
import { parseStaffAdminArgs, runStaffAdmin } from "./staff-admin.mjs";

const bad = code => error => error?.code === code;
const login = (store, phone = "+19995550101", name = "Fictional support member") => {
  const challenge = store.requestOtp({ phone });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name });
};
const input = (matchmakerId, body = "Please help with this introduction.") => ({ matchmakerId, topic: "introduction", body });

test("matchmaker and catalogue roles are independent of candidate membership and require explicit operator grants", () => {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  try {
    const helper = login(store, "+19995550701");
    assert.deepEqual(store.me(helper.account.id).staffRoles, []);
    assert.equal(store.me(helper.account.id).membership, "setup");
    assert.deepEqual(store.staff.matchmakers(helper.token).items, []);
    assert.throws(() => store.staff.requests(helper.token, {}, true), bad("permission"));
    assert.deepEqual(store.staff.setMatchmaker(helper.account.id, true), { changed: true });
    assert.deepEqual(store.staff.setMatchmaker(helper.account.id, true), { changed: false });
    assert.deepEqual(store.me(helper.account.id).staffRoles, ["matchmaker"]);
    assert.equal(store.me(helper.account.id).catalogueReviewer, false);
    assert.equal(store.me(helper.account.id).membership, "setup");
    assert.deepEqual(store.me(helper.account.id).represented, []);
    assert.throws(() => store.listProfiles(helper.account.id), bad("candidate_or_approved_link_required"));
    assert.throws(() => store.catalogue.submissions(helper.token, {}, true), bad("permission"));
    store.catalogue.setReviewer(helper.account.id, true);
    assert.deepEqual(store.me(helper.account.id).staffRoles, ["catalogue_reviewer", "matchmaker"]);
    assert.deepEqual(store.staff.matchmakers(helper.token).items.map(item => ({ ...item })), [{ id: helper.account.id, name: helper.account.name }]);
    store.staff.setMatchmaker(helper.account.id, false);
    assert.deepEqual(store.me(helper.account.id).staffRoles, ["catalogue_reviewer"]);
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM matchmaker_role_audit").get().n, 2);
    assert.throws(() => store.staff.setMatchmaker("missing", true), bad("authentication_required"));
  } finally { store.close(); }
  const disabled = new IshaanStore({ seed: true });
  try { assert.throws(() => disabled.staff.setMatchmaker("aarav", true), bad("not_found")); }
  finally { disabled.close(); }
});

test("support requests are visible only to their requester and currently enabled chosen matchmaker", () => {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  try {
    const requester = login(store), chosen = login(store, "+19995550102"), other = login(store, "+19995550103");
    store.staff.setMatchmaker(chosen.account.id, true);
    store.staff.setMatchmaker(other.account.id, true);
    const { request } = store.staff.submit(requester.token, input(chosen.account.id), "support-private-one");
    assert.deepEqual(Object.keys(request).sort(), ["id", "requester", "matchmaker", "topic", "body", "status", "resolution", "createdAt", "resolvedAt"].sort());
    assert.deepEqual(request.requester, { id: requester.account.id, name: requester.account.name });
    assert.deepEqual(request.matchmaker, { id: chosen.account.id, name: chosen.account.name });
    assert.equal(typeof request.createdAt, "number");
    assert.equal(request.resolvedAt, null);
    assert.equal(store.staff.requests(chosen.token).total, 0);
    assert.equal(store.staff.requests(chosen.token, {}, true).items[0].id, request.id);
    assert.equal(store.staff.requests(other.token, {}, true).total, 0);
    assert.throws(() => store.staff.resolve(other.token, request.id, { note: "I was not selected." }, "support-other-staff"), bad("not_found"));
    store.staff.setMatchmaker(chosen.account.id, false);
    assert.equal(store.staff.requests(requester.token).items[0].id, request.id);
    assert.throws(() => store.staff.requests(chosen.token, {}, true), bad("permission"));
    assert.throws(() => store.staff.submit(requester.token, input(chosen.account.id), "support-private-one"), bad("matchmaker_unavailable"));
    assert.throws(() => store.staff.resolve(chosen.token, request.id, { note: "No longer enabled." }, "support-revoked-staff"), bad("permission"));
  } finally { store.close(); }
});

test("support idempotency and one-time resolution remain durable across service restart", () => {
  const directory = mkdtempSync(join(tmpdir(), "ishaan-staff-")), dbPath = join(directory, "support.sqlite");
  let store;
  try {
    store = new IshaanStore({ dbPath, allowDevAuth: true, seed: true });
    const requester = login(store), helper = login(store, "+19995550102");
    store.staff.setMatchmaker(helper.account.id, true);
    const submitted = store.staff.submit(requester.token, input(helper.account.id), "support-retry-one");
    assert.deepEqual(store.staff.submit(requester.token, input(helper.account.id), "support-retry-one"), submitted);
    assert.equal(store.staff.requests(requester.token).total, 1);
    assert.throws(() => store.staff.submit(requester.token, input(helper.account.id, "Changed body"), "support-retry-one"), bad("idempotency_conflict"));
    const resolved = store.staff.resolve(helper.token, submitted.request.id, { note: "Reviewed.\nPlease choose the appropriate family contact." }, "support-resolution-one");
    assert.equal(resolved.request.status, "resolved");
    assert.equal(typeof resolved.request.resolvedAt, "number");
    assert.deepEqual(store.staff.resolve(helper.token, submitted.request.id, { note: resolved.request.resolution }, "support-resolution-one"), resolved);
    assert.throws(() => store.staff.resolve(helper.token, submitted.request.id, { note: "Another resolution" }, "support-resolution-two"), bad("support_already_resolved"));
    store.close(); store = null;
    store = new IshaanStore({ dbPath, allowDevAuth: true });
    assert.deepEqual(store.staff.requests(requester.token).items, [resolved.request]);
    assert.deepEqual(store.staff.resolve(helper.token, submitted.request.id, { note: resolved.request.resolution }, "support-resolution-one"), resolved);
    store.logout(helper.token);
    assert.throws(() => store.staff.resolve(helper.token, submitted.request.id, { note: resolved.request.resolution }, "support-resolution-one"), bad("authentication_required"));
  } finally { store?.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("support text preserves normalized Hindi and line breaks while rejecting misleading or excessive content", () => {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  try {
    const requester = login(store), helper = login(store, "+19995550102");
    store.staff.setMatchmaker(helper.account.id, true);
    const { request } = store.staff.submit(requester.token, input(helper.account.id, "  संपर्क में सहायता चाहिए।\r\nक्‍ष उदाहरण e\u0301  "), "support-unicode-one");
    assert.equal(request.body, "संपर्क में सहायता चाहिए।\nक्‍ष उदाहरण é");
    for (const [index, body] of [" ", "a".repeat(501), "a\u202eb", "a\u0000b", "a\ud800b", "a\tb", "a\u200bb"].entries()) {
      assert.throws(() => store.staff.submit(requester.token, input(helper.account.id, body), `support-invalid-${index}`), bad("validation"));
    }
    assert.throws(() => store.staff.submit(requester.token, { ...input(helper.account.id), requesterId: helper.account.id }, "support-spoof-requester"), bad("unknown_fields"));
    assert.throws(() => store.staff.resolve(helper.token, request.id, { note: "Resolved", status: "resolved" }, "support-spoof-resolution"), bad("unknown_fields"));
    assert.equal(store.staff.requests(requester.token).total, 1);
    assert.equal(store.staff.submit(requester.token, input(helper.account.id, "🙂".repeat(500)), "support-unicode-limit").request.body.length, 1000);
  } finally { store.close(); }
});

test("support limits share the requester allowance across selected matchmakers and replay does not spend it", () => {
  let now = Date.UTC(2026, 11, 20);
  const store = new IshaanStore({ allowDevAuth: true, seed: true, now: () => now });
  try {
    const requester = login(store), first = login(store, "+19995550102"), second = login(store, "+19995550103");
    store.staff.setMatchmaker(first.account.id, true);
    store.staff.setMatchmaker(second.account.id, true);
    const submitted = store.staff.submit(requester.token, input(first.account.id), "support-rate-first");
    for (let i = 0; i < 20; i++) assert.equal(store.staff.submit(requester.token, input(first.account.id), "support-rate-first").request.id, submitted.request.id);
    for (let i = 1; i < 10; i++) store.staff.submit(requester.token, input(i % 2 ? first.account.id : second.account.id), `support-rate-${i}`);
    assert.throws(() => store.staff.submit(requester.token, input(second.account.id), "support-rate-exhausted"), bad("rate_limited"));
    now += 15 * 60 * 1000;
    for (let i = 10; i < 20; i++) store.staff.submit(requester.token, input(first.account.id), `support-rate-${i}`);
    now += 15 * 60 * 1000;
    assert.throws(() => store.staff.submit(requester.token, input(second.account.id), "support-open-exhausted"), bad("support_pending_limit"));
    assert.equal(store.staff.requests(requester.token).total, 20);
    store.staff.resolve(first.token, submitted.request.id, { note: "Resolved this request." }, "support-limit-resolution");
    assert.equal(store.staff.submit(requester.token, input(second.account.id), "support-after-resolution").request.status, "open");
  } finally { store.close(); }
});

test("schema seven migration preserves existing catalogue roles, profiles and private introductions", () => {
  const directory = mkdtempSync(join(tmpdir(), "ishaan-staff-")), dbPath = join(directory, "support.sqlite");
  let store;
  try {
    store = new IshaanStore({ dbPath, allowDevAuth: true, seed: true });
    store.catalogue.setReviewer("aarav", true);
    const account = store.me("aarav").account, profile = store.getProfile("aarav", "ISH-1001").profile;
    const introduction = store.send("aarav", { fromCandidateId: "ISH-1001", toCandidateId: "ISH-1002", recipientId: "ananya", templateId: "interest", requestId: "support-migration-ping" });
    store.db.exec("DROP TABLE biodata_publications; DROP TABLE biodata_documents; DROP TABLE support_requests; DROP TABLE matchmaker_role_audit; DROP TABLE matchmaker_grants; PRAGMA user_version=7;");
    store.close(); store = null;
    store = new IshaanStore({ dbPath, allowDevAuth: true });
    assert.equal(store.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
    assert.deepEqual(store.me("aarav").account, account);
    assert.deepEqual(store.getProfile("aarav", profile.id).profile, profile);
    assert.deepEqual(store.me("aarav").staffRoles, ["catalogue_reviewer"]);
    assert.equal(store.listPings("aarav").items[0].id, introduction.ping.id);
    assert.equal(store.listPings("suresh").items.length, 0);
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM matchmaker_grants").get().n, 0);
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM support_requests").get().n, 0);
  } finally { store?.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("staff operator command refuses missing explicit development authorization and audits only actual role changes", () => {
  const directory = mkdtempSync(join(tmpdir(), "ishaan-staff-")), dbPath = join(directory, "support.sqlite");
  let store;
  try {
    store = new IshaanStore({ dbPath, allowDevAuth: true, seed: true });
    store.close(); store = null;
    assert.throws(() => parseStaffAdminArgs(["--db", dbPath, "grant", "aarav"]), /Usage:/);
    assert.throws(() => parseStaffAdminArgs(["--dev-auth", "--dev-auth", "grant", "aarav"]), /Usage:/);
    assert.throws(() => runStaffAdmin(["--dev-auth", "--db", join(directory, "missing.sqlite"), "grant", "aarav"]), /already exist/);
    assert.throws(() => runStaffAdmin(["--dev-auth", "--db", dbPath, "grant", "missing"]), bad("authentication_required"));
    assert.deepEqual(runStaffAdmin(["--dev-auth", "--db", dbPath, "grant", "aarav"]), { changed: true });
    assert.deepEqual(runStaffAdmin(["--dev-auth", "--db", dbPath, "grant", "aarav"]), { changed: false });
    store = new IshaanStore({ dbPath });
    assert.deepEqual(store.me("aarav").staffRoles, ["matchmaker"]);
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM matchmaker_role_audit").get().n, 1);
    store.close(); store = null;
    assert.deepEqual(runStaffAdmin(["--dev-auth", "--db", dbPath, "revoke", "aarav"]), { changed: true });
    store = new IshaanStore({ dbPath });
    assert.deepEqual(store.me("aarav").staffRoles, []);
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM matchmaker_role_audit").get().n, 2);
  } finally { store?.close(); rmSync(directory, { recursive: true, force: true }); }
});
