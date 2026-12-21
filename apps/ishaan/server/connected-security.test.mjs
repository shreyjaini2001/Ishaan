import test from "node:test";
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { createIshaanServer } from "./http.mjs";
import { fictionalPhoto } from "./test-fixtures/media.mjs";

async function fixture(t) {
  const api = createIshaanServer({ allowDevAuth: true, seed: true });
  const baseUrl = await api.listen(0);
  t.after(() => api.close());
  const call = (token, method, path, body, headers = {}) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const request = httpRequest(new URL(path, baseUrl), { method, headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(payload === undefined ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }),
      ...headers,
    } }, (response) => {
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("end", () => resolve({ status: response.statusCode, data: JSON.parse(Buffer.concat(chunks).toString("utf8")) }));
    });
    request.on("error", reject);
    request.end(payload);
  });
  const login = async (suffix) => {
    const requested = await call(null, "POST", "/api/dev/otp/request", { phone: `+199955501${suffix}` });
    assert.equal(requested.status, 200);
    const verified = await call(null, "POST", "/api/dev/otp/verify", { challengeId: requested.data.challengeId, code: requested.data.devCode, name: "Fictional Connected Member" });
    assert.equal(verified.status, 200);
    return verified.data;
  };
  return { api, call, login };
}

const newProfile = {
  name: "Fictional Approval Candidate", dob: "1994-01-02", gender: "female", marital: "never", city: "Pune", education: "Graduate", work: "employed", height: 165, status: "paused",
  contacts: [{ name: "Fictional Family Contact", relation: "mother", phone: "+19995550901", whatsapp: false, preferred: true }],
};

test("connected security: representation discovery exposes only owned or approved candidates", async (t) => {
  const { call, login } = await fixture(t);
  const candidate = await login("01"), full = await login("08"), reader = await login("09"), setup = await login("90");
  for (const [session, relation, edit, send, publish] of [[candidate, "self", true, true, true], [full, "father", true, true, false], [reader, "mother", false, false, false]]) {
    const me = await call(session.token, "GET", "/api/me");
    assert.equal(me.status, 200);
    assert.equal(me.data.represented.length, 1);
    const own = me.data.represented[0];
    assert.equal(own.profile.id, "ISH-1001");
    assert.equal(own.relation, relation);
    assert.equal(own.permissions.edit, edit);
    assert.equal(own.permissions.send, send);
    assert.equal(own.permissions.publish, publish);
    assert.equal(own.permissions.approve, publish);
    assert.ok(!JSON.stringify(me.data).includes("+199955501"));
  }
  const request = await call(setup.token, "POST", "/api/profiles/ISH-1001/manager-requests", { relation: "mausi", level: "full" });
  assert.equal(request.status, 201);
  assert.deepEqual((await call(setup.token, "GET", "/api/me")).data.represented, []);
  assert.equal((await call(candidate.token, "POST", `/api/grants/${request.data.grant.id}/decision`, { status: "approved", level: "restricted" })).status, 200);
  assert.equal((await call(setup.token, "GET", "/api/me")).data.represented[0].permissions.send, true);
  assert.equal((await call(candidate.token, "POST", `/api/grants/${request.data.grant.id}/decision`, { status: "revoked", level: "restricted" })).status, 200);
  assert.deepEqual((await call(setup.token, "GET", "/api/me")).data.represented, []);
});

test("connected security: bookmarks stay private to each account and cannot spoof ownership", async (t) => {
  const { call, login } = await fixture(t);
  const owner = await login("01"), manager = await login("08"), target = await login("02");
  assert.equal((await call(owner.token, "POST", "/api/saved/ISH-1002", { saved: true })).status, 200);
  assert.deepEqual((await call(owner.token, "GET", "/api/saved")).data.items.map(p => p.id), ["ISH-1002"]);
  assert.deepEqual((await call(manager.token, "GET", "/api/saved")).data.items, []);
  assert.deepEqual((await call(target.token, "GET", "/api/saved")).data.items, []);
  assert.equal((await call(manager.token, "POST", "/api/saved/ISH-1002", { saved: false, accountId: "aarav" })).status, 400);
  assert.equal((await call(manager.token, "GET", "/api/saved?accountId=aarav")).status, 400);
  assert.equal((await call(manager.token, "POST", "/api/saved/ISH-1002", { saved: true })).status, 200);
  assert.equal((await call(owner.token, "POST", "/api/saved/ISH-1002", { saved: false })).status, 200);
  assert.deepEqual((await call(owner.token, "GET", "/api/saved")).data.items, []);
  assert.deepEqual((await call(manager.token, "GET", "/api/saved")).data.items.map(p => p.id), ["ISH-1002"]);
});

test("connected security: hidden bookmarks and setup membership cannot bypass profile visibility", async (t) => {
  const { call, login } = await fixture(t);
  const owner = await login("01"), target = await login("02"), setup = await login("90");
  assert.equal((await call(setup.token, "GET", "/api/saved")).status, 403);
  assert.equal((await call(setup.token, "POST", "/api/saved/ISH-1002", { saved: true })).status, 403);
  assert.equal((await call(owner.token, "POST", "/api/saved/ISH-1002", { saved: true })).status, 200);
  assert.equal((await call(target.token, "PATCH", "/api/profiles/ISH-1002", { status: "paused" })).status, 200);
  assert.deepEqual((await call(owner.token, "GET", "/api/saved")).data.items, []);
  assert.equal((await call(owner.token, "GET", "/api/profiles/ISH-1002")).status, 404);
  assert.equal((await call(owner.token, "POST", "/api/saved/ISH-1002", { saved: true })).status, 404);
  assert.equal((await call(target.token, "PATCH", "/api/profiles/ISH-1002", { status: "active" })).status, 200);
  assert.deepEqual((await call(owner.token, "GET", "/api/saved")).data.items.map(p => p.id), ["ISH-1002"]);
});

test("connected security: preview audience matches delivery without revealing private ping contents", async (t) => {
  const { call, login } = await fixture(t);
  const owner = await login("01"), manager = await login("08"), reader = await login("09");
  const contextPath = "/api/profiles/ISH-1002/interest-context?fromCandidateId=ISH-1001";
  const context = await call(owner.token, "GET", contextPath);
  assert.equal(context.status, 200);
  assert.equal(context.data.sender.id, "aarav");
  assert.equal(context.data.remaining, 3);
  assert.equal(context.data.canSend, true);
  for (const recipient of context.data.recipients) {
    const sent = await call(owner.token, "POST", "/api/pings", { fromCandidateId: "ISH-1001", toCandidateId: "ISH-1002", recipientId: recipient.id, templateId: "interest", requestId: `preview-${recipient.id}` });
    assert.equal(sent.status, 201);
    assert.deepEqual(sent.data.ping.audience.map(p => p.id).sort(), recipient.audience.map(p => p.id).sort());
  }
  const preview = await call(manager.token, "GET", contextPath);
  assert.equal(preview.status, 200);
  assert.equal(preview.data.sender.id, "suresh");
  assert.equal(preview.data.sender.relation, "father");
  assert.equal(preview.data.remaining, 3 - context.data.recipients.length);
  assert.deepEqual((await call(manager.token, "GET", "/api/pings")).data.items, []);
  assert.equal(preview.data.pings, undefined);
  assert.equal(preview.data.responses, undefined);
  const readOnly = await call(reader.token, "GET", contextPath);
  assert.equal(readOnly.status, 200);
  assert.equal(readOnly.data.canSend, false);
});

test("connected security: context cannot impersonate unrelated representation or bypass inactive state", async (t) => {
  const { call, login } = await fixture(t);
  const owner = await login("01"), target = await login("02"), setup = await login("90");
  const path = "/api/profiles/ISH-1002/interest-context?fromCandidateId=ISH-1001";
  assert.equal((await call(setup.token, "GET", path)).status, 403);
  assert.equal((await call(owner.token, "GET", "/api/profiles/ISH-1002/interest-context?fromCandidateId=ISH-1003")).status, 403);
  assert.equal((await call(owner.token, "GET", `${path}&actorId=suresh`)).status, 400);
  assert.equal((await call(owner.token, "PATCH", "/api/profiles/ISH-1001", { status: "paused" })).status, 200);
  assert.equal((await call(owner.token, "GET", path)).data.canSend, false);
  assert.equal((await call(owner.token, "GET", "/api/me")).data.represented[0].permissions.send, false);
  assert.equal((await call(target.token, "PATCH", "/api/profiles/ISH-1002", { status: "paused" })).status, 200);
  assert.equal((await call(owner.token, "GET", path)).status, 404);
});

test("connected security: approve-and-publish is candidate-only and failed decisions remain atomic", async (t) => {
  const { call, login } = await fixture(t);
  const candidate = await login("90"), helper = await login("91"), viewer = await login("01");
  const created = await call(candidate.token, "POST", "/api/profiles", newProfile, { "Idempotency-Key": "connected-security-create" });
  assert.equal(created.status, 201);
  const id = created.data.profile.id;
  const requested = await call(helper.token, "POST", `/api/profiles/${id}/manager-requests`, { relation: "mother", level: "full" });
  assert.equal(requested.status, 201);
  const route = `/api/grants/${requested.data.grant.id}/decision`;
  assert.equal((await call(helper.token, "POST", route, { status: "approved", level: "full", publish: true })).status, 403);
  for (const body of [{ status: "approved", level: "admin", publish: true }, { status: "revoked", level: "full", publish: true }, { status: "approved", level: "full", publish: "true" }]) {
    assert.equal((await call(candidate.token, "POST", route, body)).status, 400);
    assert.equal((await call(candidate.token, "GET", `/api/profiles/${id}`)).data.profile.status, "paused");
    assert.equal((await call(helper.token, "GET", "/api/grants")).data.items[0].status, "pending");
    assert.equal((await call(viewer.token, "GET", `/api/profiles/${id}`)).status, 404);
  }
  assert.equal((await call(candidate.token, "POST", `/api/profiles/${id}/media`, { kind: "photo", data: fictionalPhoto(20).toString("base64") })).status, 201);
  assert.equal((await call(candidate.token, "POST", route, { status: "approved", level: "restricted", publish: true })).status, 200);
  assert.equal((await call(viewer.token, "GET", `/api/profiles/${id}`)).data.profile.status, "active");
  assert.equal((await call(helper.token, "GET", "/api/me")).data.represented[0].permissions.send, true);
  assert.equal((await call(helper.token, "GET", "/api/me")).data.represented[0].permissions.publish, false);
});
