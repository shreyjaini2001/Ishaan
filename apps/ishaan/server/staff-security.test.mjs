import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createIshaanServer } from "./http.mjs";
import { DEMO_MEMBERS, IshaanStore } from "./store.mjs";
import { parseStaffAdminArgs, runStaffAdmin } from "./staff-admin.mjs";

const ownPath = "/api/support/requests";
const queuePath = "/api/staff/requests";
const resolvePath = id => `${queuePath}/${encodeURIComponent(id)}/resolve`;
const input = (extra = {}) => ({ matchmakerId: "kavya", topic: "introduction", body: "Please help with a fictional introduction.", ...extra });
function login(store, idOrPhone, name = "Fictional support tester") {
  const phone = DEMO_MEMBERS.find(member => member.id === idOrPhone)?.phone ?? idOrPhone;
  const challenge = store.requestOtp({ phone });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name });
}
async function start(t, options = {}) {
  const api = createIshaanServer({ seed: true, allowDevAuth: true, ...options });
  const base = await api.listen(0);
  t.after(() => api.close());
  const call = async (token, path, body, key, method = body === undefined ? "GET" : "POST") => {
    const response = await fetch(base + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(key === undefined ? {} : { "Idempotency-Key": key }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    assert.equal(response.headers.get("cache-control"), "no-store");
    return { status: response.status, body: await response.json() };
  };
  return { api, base, call };
}
async function submit(call, token, key = "staff_security_submit", body = input()) {
  const response = await call(token, ownPath, body, key);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body.request;
}
const count = (store, table) => store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
function assertNoSecrets(value) {
  for (const key of ["phone", "email", "token", "verifiedAt", "verificationMode", "staffRoles", "catalogueReviewer"])
    assert.equal(JSON.stringify(value).includes(`"${key}":`), false, `Unexpected private field ${key}`);
}

test("support directory and histories require sign-in; setup accounts gain no candidate discovery", async t => {
  const { api, call } = await start(t);
  const setup = login(api.store, "+19995550901");
  for (const path of ["/api/support/matchmakers", ownPath, queuePath]) assert.equal((await call(undefined, path)).status, 401);
  assert.deepEqual((await call(setup.token, "/api/me")).body.staffRoles, []);
  assert.equal((await call(setup.token, "/api/profiles")).status, 403);
  assert.equal((await call(setup.token, queuePath)).status, 403);
  assert.equal((await call(setup.token, ownPath)).body.total, 0);
  api.store.staff.setMatchmaker("kavya", true);
  const directory = (await call(setup.token, "/api/support/matchmakers")).body;
  assert.deepEqual(directory.items, [{ id: "kavya", name: "Kavya Jain" }]);
  assertNoSecrets(directory);
  const item = await submit(call, setup.token);
  assert.equal(item.requester.id, setup.account.id);
  assertNoSecrets(item);
});

test("only requester and selected active matchmaker can read or resolve a support request", async t => {
  const { api, call } = await start(t);
  const owner = login(api.store, "aarav"), outsider = login(api.store, "ananya"), selected = login(api.store, "kavya"), another = login(api.store, "rhea");
  api.store.staff.setMatchmaker("kavya", true); api.store.staff.setMatchmaker("rhea", true);
  const item = await submit(call, owner.token);
  assert.equal(item.status, "open"); assert.equal(item.resolution, ""); assert.equal(item.resolvedAt, null);
  assert.equal(typeof item.createdAt, "number");
  assert.equal((await call(owner.token, ownPath)).body.items[0].id, item.id);
  assert.equal((await call(outsider.token, ownPath)).body.total, 0);
  assert.equal((await call(another.token, queuePath)).body.total, 0);
  assert.equal((await call(selected.token, queuePath)).body.items[0].id, item.id);
  assert.equal((await call(owner.token, resolvePath(item.id), { note: "Forged resolution" }, "owner_forged_resolution")).status, 403);
  assert.equal((await call(another.token, resolvePath(item.id), { note: "Wrong staff member" }, "other_staff_resolution")).status, 404);
  const resolved = await call(selected.token, resolvePath(item.id), { note: "Fictional introduction handled." }, "selected_staff_resolution");
  assert.equal(resolved.status, 200, JSON.stringify(resolved.body));
  assert.equal(resolved.body.request.status, "resolved");
  assert.equal(resolved.body.request.resolution, "Fictional introduction handled.");
  assert.equal(typeof resolved.body.request.resolvedAt, "number");
  assert.equal((await call(owner.token, ownPath)).body.items[0].status, "resolved");
  assert.equal((await call(outsider.token, ownPath)).body.total, 0);
});

test("role selection and request identity cannot be spoofed through HTTP bodies or query parameters", async t => {
  const { api, call } = await start(t);
  const owner = login(api.store, "aarav"), staff = login(api.store, "kavya"); api.store.staff.setMatchmaker("kavya", true);
  const bad = [
    { requesterId: "ananya" }, { status: "resolved" }, { resolution: "Forged" }, { createdAt: 1 }, { staffRoles: ["matchmaker"] },
    { topic: "forged" }, { matchmakerId: 1 }, { body: " " }, { body: 5 }, { body: "x".repeat(501) },
    { body: "x\u0000y" }, { body: "x\u202ey" }, { body: "x\ud800y" },
  ];
  for (const [index, extra] of bad.entries()) assert.equal((await call(owner.token, ownPath, input(extra), `staff_bad_input_${index}`)).status, 400, JSON.stringify(extra));
  for (const path of ["/api/staff/roles", "/api/staff/matchmakers", "/api/support/matchmakers"]) {
    assert.equal((await call(owner.token, path, { accountId: "aarav", role: "matchmaker" }, "staff_forged_role")).status, 404);
  }
  for (const suffix of ["?requesterId=ananya", "?limit=0", "?limit=1&limit=2", "?offset=-1"]) assert.equal((await call(owner.token, ownPath + suffix)).status, 400, suffix);
  assert.equal((await call(staff.token, queuePath + "?matchmakerId=rhea")).status, 400);
  assert.equal(count(api.store, "support_requests"), 0);
  assert.deepEqual((await call(owner.token, "/api/me")).body.staffRoles, []);
});

test("support text preserves normalized multiline Hindi and resolution validation protects pending requests", async t => {
  const { api, call } = await start(t);
  const owner = login(api.store, "aarav"), staff = login(api.store, "kavya"); api.store.staff.setMatchmaker("kavya", true);
  const item = await submit(call, owner.token, "staff_multiline_request", input({ body: "पहली पंक्ति\r\nSecond line\rThird line" }));
  assert.equal(item.body, "पहली पंक्ति\nSecond line\nThird line");
  for (const [index, extra] of [{ note: " " }, { note: "x".repeat(501) }, { note: "hidden\u2066note" }, { note: "OK", requesterId: "ananya" }, { note: "OK", status: "open" }].entries()) {
    assert.equal((await call(staff.token, resolvePath(item.id), extra, `staff_bad_resolution_${index}`)).status, 400);
  }
  assert.equal((await call(owner.token, ownPath)).body.items[0].status, "open");
  const done = await call(staff.token, resolvePath(item.id), { note: "समीक्षा की\r\nResolved" }, "staff_multiline_resolution");
  assert.equal(done.status, 200); assert.equal(done.body.request.resolution, "समीक्षा की\nResolved");
});

test("revoked matchmakers leave the directory and lose queue/write access while requester history persists", async t => {
  const { api, call } = await start(t);
  const owner = login(api.store, "aarav"), staff = login(api.store, "kavya"); api.store.staff.setMatchmaker("kavya", true);
  const item = await submit(call, owner.token);
  api.store.staff.setMatchmaker("kavya", false);
  assert.equal((await call(owner.token, "/api/support/matchmakers")).body.items.length, 0);
  assert.equal((await call(staff.token, queuePath)).status, 403);
  assert.equal((await call(staff.token, resolvePath(item.id), { note: "Now revoked" }, "staff_revoked_resolution")).status, 403);
  assert.equal((await call(owner.token, ownPath, input(), "staff_target_revoked")).status, 409);
  assert.equal((await call(owner.token, ownPath)).body.items[0].id, item.id);
  assert.deepEqual((await call(staff.token, "/api/me")).body.staffRoles, []);
});

test("support and resolution retries are stable, cannot change a decision, and recheck current role", async t => {
  const { api, call } = await start(t);
  const owner = login(api.store, "aarav"), staff = login(api.store, "kavya"); api.store.staff.setMatchmaker("kavya", true);
  const item = await submit(call, owner.token, "staff_stable_submission");
  assert.equal((await call(owner.token, ownPath, input(), "staff_stable_submission")).body.request.id, item.id);
  assert.equal((await call(owner.token, ownPath, input({ body: "Changed" }), "staff_stable_submission")).status, 409);
  const body = { note: "Completed fictional support." };
  const first = await call(staff.token, resolvePath(item.id), body, "staff_stable_resolution"); assert.equal(first.status, 200);
  assert.deepEqual((await call(staff.token, resolvePath(item.id), body, "staff_stable_resolution")).body, first.body);
  assert.equal((await call(staff.token, resolvePath(item.id), { note: "Changed" }, "staff_stable_resolution")).status, 409);
  assert.equal((await call(staff.token, resolvePath(item.id), body, "staff_second_resolution")).status, 409);
  api.store.staff.setMatchmaker("kavya", false);
  assert.equal((await call(staff.token, resolvePath(item.id), body, "staff_stable_resolution")).status, 403);
  assert.equal(count(api.store, "support_requests"), 1);
});

test("concurrent resolutions commit exactly one result", async t => {
  const { api, call } = await start(t);
  const owner = login(api.store, "aarav"), staff = login(api.store, "kavya"); api.store.staff.setMatchmaker("kavya", true);
  const item = await submit(call, owner.token);
  const results = await Promise.all(["one", "two"].map(suffix => call(staff.token, resolvePath(item.id), { note: `Resolution ${suffix}` }, `staff_concurrent_${suffix}`)));
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  const saved = (await call(owner.token, ownPath)).body.items[0];
  assert.equal(saved.resolution, results.find(result => result.status === 200).body.request.resolution);
  assert.deepEqual(api.store.db.prepare("PRAGMA foreign_key_check").all(), []);
});

async function streamWithChange(api, base, token, path, body, key, change) {
  let arrived; const began = new Promise(resolve => { arrived = resolve; });
  api.server.once("request", () => arrived());
  const data = Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const outgoing = request(base + path, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Content-Length": data.length, "Idempotency-Key": key } }, response => {
      response.resume(); response.once("end", () => resolve(response.statusCode));
    });
    outgoing.once("error", reject); outgoing.write(data.subarray(0, 1));
    began.then(() => { change(); outgoing.end(data.subarray(1)); }).catch(reject);
  });
}

test("expiry while support body streams prevents persistence and retries require authentication", async t => {
  let now = Date.UTC(2026, 11, 19);
  const { api, base, call } = await start(t, { now: () => now });
  const owner = login(api.store, "aarav"); api.store.staff.setMatchmaker("kavya", true);
  assert.equal(await streamWithChange(api, base, owner.token, ownPath, input(), "staff_stream_expired", () => { now = owner.expiresAt; }), 401);
  assert.equal(count(api.store, "support_requests"), 0);
  assert.equal((await call(owner.token, ownPath, input(), "staff_stream_expired")).status, 401);
});

test("role revocation while resolution body streams prevents persistence and retries cannot revive it", async t => {
  const { api, base, call } = await start(t);
  const owner = login(api.store, "aarav"), staff = login(api.store, "kavya"); api.store.staff.setMatchmaker("kavya", true);
  const item = await submit(call, owner.token);
  assert.equal(await streamWithChange(api, base, staff.token, resolvePath(item.id), { note: "Must not persist" }, "staff_stream_revoked", () => api.store.staff.setMatchmaker("kavya", false)), 403);
  assert.equal((await call(owner.token, ownPath)).body.items[0].status, "open");
  assert.equal((await call(staff.token, resolvePath(item.id), { note: "Must not persist" }, "staff_stream_revoked")).status, 403);
});

test("support quotas are requester-local; retries do not spend capacity and resolving restores an open slot", async t => {
  let now = Date.UTC(2026, 11, 19);
  const { api, call } = await start(t, { now: () => now });
  const owner = login(api.store, "aarav"), other = login(api.store, "ananya"), staff = login(api.store, "kavya"); api.store.staff.setMatchmaker("kavya", true);
  const ids = [];
  for (let n = 0; n < 10; n++) ids.push((await submit(call, owner.token, `staff_limit_${n}`, input({ body: `Fictional request ${n}` }))).id);
  assert.equal((await call(owner.token, ownPath, input(), "staff_rate_limit")).status, 429);
  now += 15 * 60 * 1000;
  for (let n = 10; n < 20; n++) ids.push((await submit(call, owner.token, `staff_limit_${n}`, input({ body: `Fictional request ${n}` }))).id);
  now += 15 * 60 * 1000;
  const capped = await call(owner.token, ownPath, input(), "staff_open_limit"); assert.equal(capped.status, 409); assert.equal(capped.body.error.code, "support_pending_limit");
  assert.equal((await call(owner.token, ownPath, input({ body: "Fictional request 0" }), "staff_limit_0")).status, 201);
  await submit(call, other.token, "staff_other_limit");
  const pages = await Promise.all([0, 7, 14].map(offset => call(owner.token, `${ownPath}?limit=7&offset=${offset}`)));
  assert.ok(pages.every(page => page.body.total === 20)); assert.equal(new Set(pages.flatMap(page => page.body.items.map(item => item.id))).size, 20);
  assert.equal((await call(staff.token, resolvePath(ids[0]), { note: "Handled" }, "staff_restore_slot")).status, 200);
  await submit(call, owner.token, "staff_restored_capacity");
});

test("matchmaker and catalogue roles remain separate from each other and candidate-private powers", async t => {
  const { api, call } = await start(t);
  const owner = login(api.store, "aarav"), staff = login(api.store, "kavya");
  const ping = api.store.send("aarav", { fromCandidateId: "ISH-1001", toCandidateId: "ISH-1002", recipientId: "ananya", templateId: "interest" }, "staff_private_ping").ping;
  const represented = (await call(staff.token, "/api/me")).body.represented;
  api.store.staff.setMatchmaker("kavya", true);
  const me = (await call(staff.token, "/api/me")).body;
  assert.deepEqual(me.staffRoles, ["matchmaker"]); assert.deepEqual(me.represented, represented); assert.equal(me.catalogueReviewer, false);
  assert.equal((await call(staff.token, "/api/catalogue/review")).status, 403);
  assert.equal((await call(staff.token, "/api/pings")).body.items.length, 0);
  assert.equal((await call(staff.token, `/api/pings/${ping.id}`)).status, 404);
  assert.equal((await call(staff.token, "/api/profiles/ISH-1001", { about: "Unauthorized" }, undefined, "PATCH")).status, 403);
  api.store.catalogue.setReviewer("kavya", true);
  assert.deepEqual((await call(staff.token, "/api/me")).body.staffRoles.slice().sort(), ["catalogue_reviewer", "matchmaker"]);
  api.store.staff.setMatchmaker("kavya", false);
  assert.deepEqual((await call(staff.token, "/api/me")).body.staffRoles, ["catalogue_reviewer"]);
  assert.equal((await call(staff.token, queuePath)).status, 403);
  assert.equal((await call(owner.token, "/api/pings")).body.items.length, 1);
});

test("revoking a selected recipient while a request body streams prevents delivery", async t => {
  const { api, base, call } = await start(t);
  const owner = login(api.store, "aarav"); api.store.staff.setMatchmaker("kavya", true);
  assert.equal(await streamWithChange(api, base, owner.token, ownPath, input(), "staff_stream_target_revoked", () => api.store.staff.setMatchmaker("kavya", false)), 409);
  assert.equal(count(api.store, "support_requests"), 0);
  assert.equal((await call(owner.token, ownPath)).body.total, 0);
});

test("the staff resolution allowance is shared across requesters and confirmed retries spend no extra allowance", async t => {
  let now = Date.UTC(2026, 11, 19);
  const { api, call } = await start(t, { now: () => now });
  const staff = login(api.store, "kavya"); api.store.staff.setMatchmaker("kavya", true);
  const ids = [];
  for (const [index, member] of ["aarav", "ananya", "rhea", "nisha", "dev", "mihir", "suresh"].entries()) {
    const owner = login(api.store, member);
    for (let n = 0; n < (index < 6 ? 10 : 1); n++) ids.push((await submit(call, owner.token, `staff_resolution_limit_${index}_${n}`)).id);
  }
  for (let n = 0; n < 60; n++) assert.equal((await call(staff.token, resolvePath(ids[n]), { note: "Handled" }, `staff_resolution_quota_${n}`)).status, 200);
  assert.equal((await call(staff.token, resolvePath(ids[0]), { note: "Handled" }, "staff_resolution_quota_0")).status, 200);
  const capped = await call(staff.token, resolvePath(ids[60]), { note: "Handled" }, "staff_resolution_quota_60");
  assert.equal(capped.status, 429); assert.equal(capped.body.error.code, "rate_limited");
  now += 15 * 60 * 1000;
  assert.equal((await call(staff.token, resolvePath(ids[60]), { note: "Handled" }, "staff_resolution_quota_60")).status, 200);
});

test("the local staff CLI rejects missing flags, invalid account identifiers and production mode without granting roles", () => {
  assert.throws(() => parseStaffAdminArgs(["grant", "aarav"]), /Usage:/);
  for (const id of ["../aarav", "aarav;echo", "a".repeat(121), ""]) assert.throws(() => parseStaffAdminArgs(["--dev-auth", "grant", id]), /Usage:/);
  const root = resolve(tmpdir()), folder = mkdtempSync(join(root, "ishaan-staff-security-")), dbPath = join(folder, "fixture.sqlite");
  let store;
  const previous = process.env.NODE_ENV;
  try {
    store = new IshaanStore({ dbPath, seed: true, allowDevAuth: true }); store.close(); store = null;
    process.env.NODE_ENV = "production";
    assert.throws(() => runStaffAdmin(["--dev-auth", "--db", dbPath, "grant", "aarav"]), /forbidden in production/);
    if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous;
    store = new IshaanStore({ dbPath });
    assert.equal(count(store, "matchmaker_grants"), 0); assert.equal(count(store, "matchmaker_role_audit"), 0);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous;
    store?.close(); assert.ok(resolve(folder).startsWith(join(root, "ishaan-staff-security-"))); rmSync(folder, { recursive: true, force: true });
  }
});
