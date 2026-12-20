import test from "node:test";
import assert from "node:assert/strict";
import { createIshaanServer } from "./http.mjs";
import { createApiClient, createRequestId } from "../src/api-client.mjs";
import { createConnectedSession } from "../src/connected-session.mjs";

test("connected staff journey: separate reviewer/matchmaker account handles addressed help without a candidate profile", async t => {
  const api = createIshaanServer({ allowDevAuth: true, seed: true });
  const baseUrl = await api.listen(0);
  t.after(() => api.close());
  const login = async (phone, name) => {
    const session = createConnectedSession({ client: createApiClient({ baseUrl }) });
    const challenge = await session.requestOtp(phone);
    assert.ok(challenge);
    assert.ok(await session.verifyOtp(challenge.devCode, name));
    assert.equal(session.getSnapshot().error, null);
    t.after(() => session.dispose());
    return session;
  };
  const helper = await login("+19995550721", "Fictional Community Helper");
  const helperId = helper.getSnapshot().account.id;
  api.store.catalogue.setReviewer(helperId, true);
  api.store.staff.setMatchmaker(helperId, true);
  await helper.refresh();
  assert.deepEqual(helper.getSnapshot().staffRoles, ["catalogue_reviewer", "matchmaker"]);
  assert.equal(helper.getSnapshot().membership, "setup");
  assert.deepEqual(helper.getSnapshot().represented, []);
  assert.deepEqual(helper.getSnapshot().profiles, []);

  const member = await login("+19995550101", "Fictional Member");
  const outsider = await login("+19995550102", "Another Fictional Member");
  assert.deepEqual((await member.listMatchmakers()).items, [{ id: helperId, name: "Fictional Community Helper" }]);
  const submitted = await member.createSupportRequest({
    matchmakerId: helperId, topic: "profile", body: "प्रोफ़ाइल में सहायता चाहिए।\r\nकृपया जानकारी दें।",
  }, createRequestId());
  assert.equal(submitted.request.status, "open");
  assert.equal(submitted.request.body, "प्रोफ़ाइल में सहायता चाहिए।\nकृपया जानकारी दें।");
  assert.equal(typeof submitted.request.createdAt, "number");
  assert.equal(submitted.request.resolvedAt, null);
  assert.equal((await outsider.listSupportRequests()).total, 0);
  assert.equal((await member.listSupportRequests()).items[0].id, submitted.request.id);
  const assigned = await helper.listStaffRequests({ limit: 20, offset: 0 });
  assert.equal(assigned.total, 1);
  assert.equal(assigned.items[0].requester.id, "aarav");
  assert.ok(!JSON.stringify(assigned).includes("+19995550101"));
  const resolved = await helper.resolveSupportRequest(submitted.request.id, {
    note: "प्रोफ़ाइल में परिवार वाला भाग खोलें।\nविवरण बाद में भी पूरा कर सकते हैं।",
  }, createRequestId());
  assert.equal(resolved.request.status, "resolved");
  assert.equal(typeof resolved.request.resolvedAt, "number");
  const history = await member.listSupportRequests();
  assert.equal(history.items[0].resolution, resolved.request.resolution);
  assert.deepEqual((await helper.loadPings()).items, []);
  assert.equal(api.store.db.prepare("SELECT count(*) AS n FROM pings").get().n, 0);
  assert.equal(api.store.db.prepare("SELECT count(*) AS n FROM profiles").get().n, 7);

  const name = await member.submitCatalogue({ name: "Fictional Greenfield", note: "Example catalogue request" });
  assert.equal((await helper.listCatalogueReview()).items[0].id, name.submission.id);
  await helper.decideCatalogue(name.submission.id, { action: "create", note: "Reviewed fictional name" });
  assert.equal((await member.listCatalogueSubmissions()).items[0].status, "approved");

  api.store.staff.setMatchmaker(helperId, false);
  await assert.rejects(helper.listStaffRequests(), { status: 403 });
  assert.deepEqual(helper.getSnapshot().staffRoles, ["catalogue_reviewer"]);
  assert.deepEqual((await member.listMatchmakers()).items, []);
  assert.equal((await member.listSupportRequests()).items[0].status, "resolved");
  await helper.logout();
  assert.deepEqual(helper.getSnapshot().staffRoles, []);
});
