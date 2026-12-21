import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { createIshaanServer } from "./http.mjs";
import { DEMO_MEMBERS } from "./store.mjs";
import { createApiClient } from "../src/api-client.mjs";
import { createConnectedSession } from "../src/connected-session.mjs";
import { fictionalPhoto } from "./test-fixtures/media.mjs";

const draft = (overrides = {}) => ({
  name: "Fictional Connected Candidate", dob: "1995-03-02", gender: "female", marital: "never",
  city: "Pune", workCity: "Example Remote City", education: "B.Arch", work: "employed", height: "१६५",
  contacts: [{ name: "Fictional Parent", relation: "mother", phone: "+19995550700", preferred: true, whatsapp: true }],
  eventId: { code: "00054", eventName: "Example event", year: "२०२०" },
  siblingSummary: { brothersMarried: "०" },
  ...overrides,
});
async function start(t, options = {}) {
  const api = createIshaanServer({ dbPath: ":memory:", allowDevAuth: true, seed: true, ...options });
  t.after(() => api.close());
  return { api, baseUrl: await api.listen(0) };
}
function workspace(baseUrl, options = {}) {
  const client = createApiClient({ baseUrl, ...options });
  const session = createConnectedSession({ client });
  return { client, session };
}
async function login(session, memberOrPhone, name = "Fictional Connected Member") {
  const phone = DEMO_MEMBERS.find((member) => member.id === memberOrPhone)?.phone ?? memberOrPhone;
  const requested = await session.requestOtp(phone);
  assert.ok(requested, JSON.stringify(session.getSnapshot().error));
  assert.equal(session.getSnapshot().phase, "challenge");
  const result = await session.verifyOtp(requested.devCode, name);
  assert.ok(result, JSON.stringify(session.getSnapshot().error));
  assert.equal(session.getSnapshot().phase, "ready");
  assert.equal(session.getSnapshot().challenge, null);
  assert.equal(session.getSnapshot().error, null);
  return result.account;
}
const currentRepresentation = (session) => session.getSnapshot().represented.find((entry) => entry.profile.id === session.getSnapshot().selectedCandidateId);
const ids = (entries) => entries.map((entry) => entry.id).sort();

test("connected signup saves a paused reviewed profile before an explicit candidate publication", async (t) => {
  const { baseUrl } = await start(t);
  const { session } = workspace(baseUrl);
  await login(session, "+19995550701", "Fictional Candidate");
  assert.equal(session.getSnapshot().membership, "setup");
  assert.deepEqual(session.getSnapshot().profiles, []);
  const created = await session.saveProfile(draft({ status: "active", verified: true, phone: "+19995550701", photos: ["private-local-file"] }));
  assert.ok(created, JSON.stringify(session.getSnapshot().error));
  assert.equal(created.profile.status, "paused", "draft flags cannot silently publish");
  assert.equal(created.profile.eventId.code, "00054");
  assert.equal(created.profile.height, 165);
  assert.equal(created.profile.phone, undefined);
  assert.equal(created.profile.photos, undefined);
  assert.equal(currentRepresentation(session).permissions.publish, true);
  assert.equal(currentRepresentation(session).permissions.send, false);
  const viewer = workspace(baseUrl).session;
  await login(viewer, "aarav");
  await viewer.search({ q: "00054" });
  assert.equal(viewer.getSnapshot().profiles.length, 0);
  assert.ok(await session.uploadProfileMedia(created.profile.id, "photo", fictionalPhoto(20).toString("base64")));
  await session.setStatus(created.profile.id, "active");
  assert.equal(currentRepresentation(session).permissions.send, true);
  await viewer.search({ q: "०००५४" });
  assert.deepEqual(ids(viewer.getSnapshot().profiles), [created.profile.id]);
});

test("connected parent request is candidate-approved with publication then uses the parent's own sender identity", async (t) => {
  const { baseUrl } = await start(t);
  const candidate = workspace(baseUrl).session, parent = workspace(baseUrl).session;
  const candidateAccount = await login(candidate, "+19995550702", "Fictional Daughter");
  const created = await candidate.saveProfile(draft({ name: "Fictional Daughter" }));
  const id = created.profile.id;
  const parentAccount = await login(parent, "+19995550703", "Fictional Mother");
  const requested = await parent.requestManager(id, { relation: "mother", level: "full" });
  assert.equal(requested.grant.status, "pending");
  assert.equal(parent.getSnapshot().represented.length, 0);
  await candidate.refresh();
  assert.ok(candidate.getSnapshot().grants.some((grant) => grant.id === requested.grant.id));
  assert.ok(await candidate.uploadProfileMedia(id, "photo", fictionalPhoto(20).toString("base64")));
  await candidate.decideGrant(requested.grant.id, { status: "approved", level: "full", publish: true });
  assert.equal(currentRepresentation(candidate).profile.status, "active");
  await parent.refresh();
  assert.equal(currentRepresentation(parent).permissions.edit, true);
  assert.equal(currentRepresentation(parent).permissions.publish, false);
  await parent.saveProfile({ ...currentRepresentation(parent).profile, workCity: "Another Example City", phone: "+19995550999", verified: true }, id);
  assert.equal(currentRepresentation(parent).profile.workCity, "Another Example City");
  assert.equal(parent.getSnapshot().account.id, parentAccount.id);
  const context = await parent.openInterest("ISH-1001");
  assert.equal(context.sender.id, parentAccount.id);
  assert.equal(context.sender.relation, "mother");
  assert.equal(context.sender.candidateName, "Fictional Daughter");
  const recipient = context.recipients.find((entry) => entry.id === "suresh");
  assert.deepEqual(ids(recipient.audience), [candidateAccount.id, parentAccount.id, "aarav", "suresh"].sort());
  const sent = await parent.sendInterest({ recipientId: "suresh", templateId: "contact" });
  assert.equal(sent.ping.senderId, parentAccount.id);
  assert.equal(sent.ping.senderName, "Fictional Mother");
  assert.equal(sent.ping.relation, "mother");
  assert.equal(sent.ping.fromCandidateName, "Fictional Daughter");
  await candidate.refresh();
  assert.deepEqual(ids(candidate.getSnapshot().pings), [sent.ping.id]);
  assert.equal(candidate.getSnapshot().account.id, candidateAccount.id);
});

test("reader context allows inspection and personal bookmarks but blocks editing and sending", async (t) => {
  const { baseUrl } = await start(t);
  const reader = workspace(baseUrl).session;
  await login(reader, "rekha");
  assert.equal(currentRepresentation(reader).permissions.edit, false);
  assert.equal(currentRepresentation(reader).permissions.send, false);
  assert.equal((await reader.openInterest("ISH-1002")).canSend, false);
  assert.equal(await reader.sendInterest({ recipientId: "ananya", templateId: "interest" }), null);
  assert.equal(reader.getSnapshot().error.code, "permission");
  assert.equal(await reader.saveProfile({ ...currentRepresentation(reader).profile, workCity: "Disallowed change" }, "ISH-1001"), null);
  assert.equal(reader.getSnapshot().error.code, "permission");
  assert.notEqual(currentRepresentation(reader).profile.workCity, "Disallowed change");
  await reader.toggleSaved("ISH-1002", true);
  assert.deepEqual(ids(reader.getSnapshot().saved), ["ISH-1002"]);
  assert.deepEqual(reader.getSnapshot().pings, []);
});

test("context audience matches actual private and family inboxes while aggregate quota is shared", async (t) => {
  const { baseUrl } = await start(t);
  const sessions = Object.fromEntries(["aarav", "suresh", "rekha", "ananya", "neeta"].map((name) => [name, workspace(baseUrl).session]));
  for (const [name, session] of Object.entries(sessions)) await login(session, name);
  const directContext = await sessions.aarav.openInterest("ISH-1002");
  assert.deepEqual(ids(directContext.recipients.find((entry) => entry.id === "ananya").audience), ["aarav", "ananya"]);
  const direct = await sessions.aarav.sendInterest({ recipientId: "ananya", templateId: "interest" });
  const familyContext = await sessions.suresh.openInterest("ISH-1002");
  assert.equal(familyContext.remaining, 2);
  assert.deepEqual(ids(familyContext.recipients.find((entry) => entry.id === "neeta").audience), ["aarav", "ananya", "neeta", "suresh"]);
  const family = await sessions.suresh.sendInterest({ recipientId: "neeta", templateId: "call" });
  for (const session of Object.values(sessions)) await session.refresh();
  assert.deepEqual(ids(sessions.aarav.getSnapshot().pings), [direct.ping.id, family.ping.id].sort());
  assert.deepEqual(ids(sessions.ananya.getSnapshot().pings), [direct.ping.id, family.ping.id].sort());
  assert.deepEqual(ids(sessions.suresh.getSnapshot().pings), [family.ping.id]);
  assert.deepEqual(ids(sessions.neeta.getSnapshot().pings), [family.ping.id]);
  assert.deepEqual(sessions.rekha.getSnapshot().pings, []);
  const remaining = await sessions.rekha.openInterest("ISH-1002");
  assert.equal(remaining.remaining, 1);
  assert.equal(remaining.canSend, false);
  await sessions.neeta.respond(direct.ping.id, "interested");
  assert.equal(sessions.neeta.getSnapshot().error.code, "not_found");
  await sessions.ananya.respond(direct.ping.id, "declined");
  assert.equal((await sessions.suresh.openInterest("ISH-1002")).closed, true);
});

test("lost HTTP response after delivery retries the same interest without consuming a second quota slot", async (t) => {
  const { baseUrl } = await start(t);
  const submittedKeys = [];
  let loseNextPingResponse = true;
  const fetchImpl = async (url, options) => {
    const response = await fetch(url, options);
    if (options.method === "POST" && new URL(url).pathname === "/api/pings") {
      submittedKeys.push(JSON.parse(options.body).requestId);
      if (loseNextPingResponse) { loseNextPingResponse = false; await response.arrayBuffer(); throw new TypeError("Simulated lost response after server commit"); }
    }
    return response;
  };
  const candidate = workspace(baseUrl, { fetchImpl }).session;
  await login(candidate, "aarav");
  await candidate.openInterest("ISH-1002");
  assert.equal(await candidate.sendInterest({ recipientId: "ananya", templateId: "interest" }), null);
  assert.equal(candidate.getSnapshot().error.code, "network_error");
  const retry = await candidate.sendInterest({ recipientId: "ananya", templateId: "interest" });
  assert.equal(retry.remaining, 2);
  assert.equal(submittedKeys[0], submittedKeys[1]);
  assert.equal(candidate.getSnapshot().pings.length, 1);
  for (const templateId of ["call", "contact"]) {
    await candidate.openInterest("ISH-1002");
    assert.ok(await candidate.sendInterest({ recipientId: "ananya", templateId }));
  }
  const exhausted = await candidate.openInterest("ISH-1002");
  assert.equal(exhausted.remaining, 0);
  assert.equal(exhausted.canSend, false);
  assert.equal(await candidate.sendInterest({ recipientId: "ananya", templateId: "interest" }), null);
  assert.equal(candidate.getSnapshot().pings.length, 3);
});

test("confirmed delivery with a failed dashboard refresh remains successful and refresh retry sends no extra ping", async (t) => {
  const { baseUrl } = await start(t);
  let failNextSaved = false, pingRequests = 0;
  const fetchImpl = async (url, options) => {
    const path = new URL(url).pathname;
    if (path === "/api/saved" && failNextSaved) { failNextSaved = false; throw new TypeError("Simulated refresh interruption"); }
    const response = await fetch(url, options);
    if (path === "/api/pings" && options.method === "POST") { pingRequests++; failNextSaved = true; }
    return response;
  };
  const session = workspace(baseUrl, { fetchImpl }).session;
  await login(session, "aarav");
  await session.openInterest("ISH-1002");
  const result = await session.sendInterest({ recipientId: "ananya", templateId: "interest" });
  assert.ok(result?.ping.id, "write was acknowledged before the dashboard refresh failed");
  assert.equal(session.getSnapshot().error.code, "refresh_failed");
  assert.equal(session.getSnapshot().interest, null);
  await session.refresh();
  assert.equal(session.getSnapshot().error, null);
  assert.equal(pingRequests, 1);
  assert.deepEqual(ids(session.getSnapshot().pings), [result.ping.id]);
  assert.equal((await session.openInterest("ISH-1002")).remaining, 2);
});

test("revoked representative retains own historical inbox while losing discovery and future delegated actions", async (t) => {
  const { baseUrl } = await start(t);
  const candidate = workspace(baseUrl).session, parent = workspace(baseUrl).session;
  await login(candidate, "aarav"); await login(parent, "suresh");
  await parent.toggleSaved("ISH-1002", true);
  await parent.openInterest("ISH-1002");
  const family = await parent.sendInterest({ recipientId: "neeta", templateId: "interest" });
  await candidate.openInterest("ISH-1002");
  const direct = await candidate.sendInterest({ recipientId: "ananya", templateId: "call" });
  const grant = candidate.getSnapshot().grants.find((entry) => entry.accountId === "suresh");
  await candidate.decideGrant(grant.id, { status: "revoked", level: "full" });
  await parent.refresh();
  const revoked = parent.getSnapshot();
  assert.equal(revoked.membership, "setup");
  assert.deepEqual(revoked.represented, []);
  assert.deepEqual(revoked.saved, []);
  assert.deepEqual(revoked.profiles, []);
  assert.deepEqual(ids(revoked.pings), [family.ping.id]);
  assert.ok(!revoked.pings.some((ping) => ping.id === direct.ping.id));
  assert.equal(await parent.openInterest("ISH-1002"), null);
  assert.equal(parent.getSnapshot().error.code, "candidate_or_approved_link_required");
  assert.equal(await parent.sendInterest({ recipientId: "neeta", templateId: "contact" }), null);
  assert.equal(parent.getSnapshot().error.code, "permission");
  await parent.loadPings();
  assert.deepEqual(ids(parent.getSnapshot().pings), [family.ping.id]);
});

test("starting a different member sign-in clears private caches and ignores a late real HTTP search response", async (t) => {
  const { baseUrl } = await start(t);
  let holdSearch = false, releaseResponse, notifyHeld;
  const held = new Promise((resolve) => { notifyHeld = resolve; });
  const released = new Promise((resolve) => { releaseResponse = resolve; });
  const fetchImpl = async (url, options) => {
    const response = await fetch(url, options);
    if (holdSearch && new URL(url).pathname === "/api/profiles") { notifyHeld(); await released; }
    return response;
  };
  const { session } = workspace(baseUrl, { fetchImpl });
  await login(session, "aarav");
  await session.toggleSaved("ISH-1002", true);
  await session.openProfile("ISH-1002");
  await session.openInterest("ISH-1002");
  assert.equal(session.getSnapshot().saved.length, 1);
  holdSearch = true;
  const pendingSearch = session.search({ q: "Ananya" });
  await held;
  const newChallenge = await session.requestOtp("+19995550704");
  for (const key of ["saved", "profiles", "pings", "represented", "grants"]) assert.deepEqual(session.getSnapshot()[key], []);
  assert.equal(session.getSnapshot().detail, null);
  assert.equal(session.getSnapshot().interest, null);
  assert.equal(session.getSnapshot().account, null);
  releaseResponse();
  assert.equal(await pendingSearch, null);
  assert.equal(session.getSnapshot().phase, "challenge");
  await session.verifyOtp(newChallenge.devCode, "Another Fictional Member");
  assert.equal(session.getSnapshot().membership, "setup");
  assert.deepEqual(session.getSnapshot().saved, []);
  assert.deepEqual(session.getSnapshot().profiles, []);
  assert.notEqual(session.getSnapshot().account.id, "aarav");
  await session.logout();
  assert.equal(session.getSnapshot().phase, "signedOut");
  assert.equal(session.getSnapshot().account, null);
});

test("private bookmarks persist by signed-in account across an actual API restart", async () => {
  const parentFolder = resolve(tmpdir()), folder = mkdtempSync(join(parentFolder, "ishaan-connected-integration-")), dbPath = join(folder, "test.sqlite");
  let api = createIshaanServer({ dbPath, allowDevAuth: true, seed: true });
  try {
    let baseUrl = await api.listen(0);
    let parent = workspace(baseUrl).session, candidate = workspace(baseUrl).session;
    await login(parent, "suresh"); await login(candidate, "aarav");
    await parent.toggleSaved("ISH-1002", true); await parent.toggleSaved("ISH-1002", true);
    assert.deepEqual(ids(parent.getSnapshot().saved), ["ISH-1002"]);
    assert.deepEqual(candidate.getSnapshot().saved, []);
    await api.close();
    api = createIshaanServer({ dbPath, allowDevAuth: true, seed: true });
    baseUrl = await api.listen(0);
    parent = workspace(baseUrl).session; candidate = workspace(baseUrl).session;
    await login(parent, "suresh"); await login(candidate, "aarav");
    assert.deepEqual(ids(parent.getSnapshot().saved), ["ISH-1002"]);
    assert.deepEqual(candidate.getSnapshot().saved, []);
    await parent.toggleSaved("ISH-1002", false);
    assert.deepEqual(parent.getSnapshot().saved, []);
    assert.deepEqual(parent.getSnapshot().pings, []);
  } finally {
    await api.close();
    const resolved = resolve(folder);
    assert.equal(dirname(resolved), parentFolder);
    assert.ok(basename(resolved).startsWith("ishaan-connected-integration-"));
    rmSync(resolved, { recursive: true, force: true });
  }
});
