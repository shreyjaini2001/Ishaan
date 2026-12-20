import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { createIshaanServer } from "./http.mjs";
import { DEMO_MEMBERS } from "./store.mjs";

const profilePath = "/api/profiles/ISH-1001";
const extras = () => ({
  socialLinks: { linkedin: "https://www.linkedin.com/in/example-member/", instagram: "https://www.instagram.com/example.member/", facebook: "https://www.facebook.com/example.member" },
  parentWork: { father: { type: "employed", role: "Fictional teacher", organization: "Example school" }, mother: { type: "business", role: "Fictional proprietor", organization: "Example studio" } },
  familyBusiness: { status: "yes", name: "Example family enterprise", details: "Fictional stationery business." },
});
function login(store, idOrPhone) {
  const phone = DEMO_MEMBERS.find(member => member.id === idOrPhone)?.phone ?? idOrPhone;
  const challenge = store.requestOtp({ phone });
  return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional profile tester" });
}
async function start(t, options = {}) {
  const api = createIshaanServer({ allowDevAuth: true, seed: true, ...options });
  const base = await api.listen(0); t.after(() => api.close());
  const call = async (token, path = profilePath, body, method = body === undefined ? "GET" : "PATCH") => {
    const response = await fetch(base + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    assert.equal(response.headers.get("cache-control"), "no-store");
    return { status: response.status, body: await response.json() };
  };
  return { api, base, call };
}

test("optional profile extras persist under candidate and full-manager authority without expanding read-only access", async t => {
  const { api, call } = await start(t);
  const owner = login(api.store, "aarav"), manager = login(api.store, "suresh"), reader = login(api.store, "rekha"), outsider = login(api.store, "ananya");
  const initial = await call(owner.token, profilePath, extras()); assert.equal(initial.status, 200, JSON.stringify(initial.body));
  assert.equal(initial.body.profile.parentWork.father.role, "Fictional teacher");
  assert.equal(initial.body.profile.parentWork.mother.type, "business");
  const changed = await call(manager.token, profilePath, { parentWork: { father: { role: "Fictional principal" } } });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.profile.parentWork.father.role, "Fictional principal");
  assert.equal(changed.body.profile.parentWork.father.organization, "Example school");
  assert.deepEqual(changed.body.profile.parentWork.mother, initial.body.profile.parentWork.mother);
  api.store.db.prepare("UPDATE grants SET level='restricted' WHERE account_id='suresh'").run();
  assert.equal((await call(manager.token, profilePath, { parentWork: { father: { role: "No longer editable" } } })).status, 403);
  for (const token of [reader.token, outsider.token]) assert.equal((await call(token, profilePath, { socialLinks: { linkedin: "" } })).status, 403);
  assert.equal((await call(undefined, profilePath)).status, 401);
  assert.equal((await call(outsider.token, profilePath)).body.profile.parentWork.father.role, "Fictional principal");
});

test("nested updates preserve untouched siblings and clearing optional values cannot resurrect hidden business details", async t => {
  const { api, call } = await start(t); const owner = login(api.store, "aarav");
  const before = await call(owner.token, profilePath, extras()); assert.equal(before.status, 200);
  const cleared = await call(owner.token, profilePath, { socialLinks: { linkedin: "" }, parentWork: { mother: { role: "" } }, familyBusiness: { status: "no" } });
  assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
  const current = cleared.body.profile;
  assert.equal(current.socialLinks.linkedin, ""); assert.equal(current.socialLinks.instagram, before.body.profile.socialLinks.instagram);
  assert.deepEqual(current.parentWork.father, before.body.profile.parentWork.father);
  assert.equal(current.parentWork.mother.role, ""); assert.equal(current.parentWork.mother.organization, "Example studio");
  assert.deepEqual(current.familyBusiness, { status: "no", name: "", details: "" });
  const unrelated = await call(owner.token, profilePath, { about: "A fictional profile note." }); assert.equal(unrelated.status, 200);
  assert.deepEqual(unrelated.body.profile.socialLinks, current.socialLinks); assert.deepEqual(unrelated.body.profile.familyBusiness, current.familyBusiness);
  const again = await call(owner.token, profilePath, { familyBusiness: { status: "yes" } }); assert.equal(again.status, 200);
  assert.deepEqual(again.body.profile.familyBusiness, { status: "yes", name: "", details: "" });
});

test("hostile social links and extra nested keys fail atomically without changing published profile data", async t => {
  const { api, call } = await start(t); const owner = login(api.store, "aarav");
  const saved = await call(owner.token, profilePath, extras()); assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const baseline = saved.body.profile;
  const invalid = [
    { socialLinks: { linkedin: "javascript:alert(1)" } },
    { socialLinks: { linkedin: "https://www.linkedin.com.evil.example/in/example" } },
    { socialLinks: { instagram: "https://www.instagram.com@evil.example/example" } },
    { socialLinks: { instagram: "https://www.instagram.com:443/example" } },
    { socialLinks: { facebook: "https://www.facebook.com/l.php?u=https://evil.example" } },
    { socialLinks: { linkedin: "https://www.linkedin.com/in/%2e%2e/redir" } },
    { socialLinks: { instagram: "https://www.instagram.com/example%2fother" } },
    { socialLinks: { facebook: "https://www.facebook.com/profile.php?id=123&id=456" } },
    { socialLinks: { linkedin: "https://www.linkedin.com/in/example\u202e" } },
    { socialLinks: { linkedin: "https://www.linkedin.com/in/example", verified: true } },
    { parentWork: { father: { type: "employed", salary: "private" } } },
    { parentWork: { father: { type: "forged" } } },
    { parentWork: { mother: { organization: "x".repeat(5000) } } },
    { familyBusiness: { status: "yes", income: 500 } },
    { familyBusiness: { status: "forged" } },
    { familyBusiness: { status: "yes", details: "Hidden\u0000text" } },
    { parentWork: [] }, { socialLinks: [] }, { familyBusiness: [] },
  ];
  for (const [index, body] of invalid.entries()) {
    const result = await call(owner.token, profilePath, { about: "Must not commit", ...body });
    assert.equal(result.status, 400, `Input ${index}: ${JSON.stringify(result.body)}`);
  }
  assert.deepEqual((await call(owner.token)).body.profile, baseline);
});

test("public profile projection omits malformed legacy links and unknown extras fields", async t => {
  const { api, call } = await start(t); const owner = login(api.store, "aarav"), viewer = login(api.store, "ananya");
  const row = api.store.db.prepare("SELECT data FROM profiles WHERE id='ISH-1001'").get(), data = JSON.parse(row.data);
  Object.assign(data, extras(), { socialLinks: { linkedin: "https://evil.example/secret", instagram: "https://www.instagram.com/example.member/?tracking=1", facebook: {}, privateToken: "fictional-private-value" } });
  data.parentWork.father.internalNote = "fictional-private-value"; data.familyBusiness.internalNote = "fictional-private-value";
  api.store.db.prepare("UPDATE profiles SET data=? WHERE id='ISH-1001'").run(JSON.stringify(data));
  for (const token of [owner.token, viewer.token]) {
    const result = await call(token); assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.profile.socialLinks.linkedin, ""); assert.equal(result.body.profile.socialLinks.facebook, "");
    assert.ok(!JSON.stringify(result.body).includes("evil.example")); assert.ok(!JSON.stringify(result.body).includes("fictional-private-value"));
  }
  const discovered = await call(viewer.token, "/api/profiles"); assert.equal(discovered.status, 200);
  assert.ok(!JSON.stringify(discovered.body).includes("fictional-private-value"));
});

test("profile extras do not change private-interest audiences or grant staff profile editing", async t => {
  const { api, call } = await start(t); const owner = login(api.store, "aarav"), manager = login(api.store, "suresh"), staff = login(api.store, "kavya");
  api.store.staff.setMatchmaker("kavya", true); api.store.catalogue.setReviewer("kavya", true);
  const ping = api.store.send("aarav", { fromCandidateId: "ISH-1001", toCandidateId: "ISH-1002", recipientId: "ananya", templateId: "interest" }, "profile_extras_private_ping").ping;
  assert.equal((await call(owner.token, profilePath, extras())).status, 200);
  assert.equal((await call(staff.token, profilePath, extras())).status, 403);
  for (const token of [manager.token, staff.token]) {
    assert.equal((await call(token, "/api/pings")).body.items.length, 0);
    assert.equal((await call(token, `/api/pings/${ping.id}`)).status, 404);
  }
});

async function streamingPatch(api, base, token, body, change) {
  let arrived; const began = new Promise(resolve => { arrived = resolve; }); api.server.once("request", () => arrived());
  const bytes = Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const outgoing = request(base + profilePath, { method: "PATCH", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Content-Length": bytes.length } }, response => { response.resume(); response.once("end", () => resolve(response.statusCode)); });
    outgoing.once("error", reject); outgoing.write(bytes.subarray(0, 1));
    began.then(() => { change(); outgoing.end(bytes.subarray(1)); }).catch(reject);
  });
}

test("an expired session or revoked manager cannot commit extras after a delayed request body", async t => {
  let now = Date.UTC(2026, 11, 20);
  const { api, base, call } = await start(t, { now: () => now }); const owner = login(api.store, "aarav"), manager = login(api.store, "suresh");
  assert.equal(await streamingPatch(api, base, manager.token, extras(), () => api.store.db.prepare("UPDATE grants SET status='revoked' WHERE account_id='suresh'").run()), 403);
  assert.equal(await streamingPatch(api, base, owner.token, extras(), () => { now = owner.expiresAt; }), 401);
  const fresh = login(api.store, "aarav");
  const current = (await call(fresh.token)).body.profile;
  assert.ok(!JSON.stringify(current).includes("Example family enterprise"));
});
