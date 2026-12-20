import test from "node:test";
import assert from "node:assert/strict";
import { createIshaanServer } from "./http.mjs";
import { createApiClient } from "../src/api-client.mjs";
import { createConnectedSession } from "../src/connected-session.mjs";
import { catalogueLabel, suggestParivaars } from "../src/catalogue.mjs";

test("connected catalogue journey: submit, review, choose a branch, search its reviewed Hindi name and alias", async t => {
  const api = createIshaanServer({ allowDevAuth: true, seed: true });
  const baseUrl = await api.listen(0);
  t.after(() => api.close());
  api.store.catalogue.setReviewer("kavya", true);
  const login = async phone => {
    const session = createConnectedSession({ client: createApiClient({ baseUrl }) });
    const challenge = await session.requestOtp(phone);
    assert.ok(challenge);
    assert.ok(await session.verifyOtp(challenge.devCode, "Fictional Catalogue Tester"));
    assert.equal(session.getSnapshot().error, null);
    t.after(() => session.dispose());
    return session;
  };
  const candidate = await login("+19995550101"), reviewer = await login("+19995550103"), outsider = await login("+19995550102");
  const input = { name: "Example Orchard", nameHi: "उदाहरण उपवन", context: "Fictional locality\r\nExample village", note: "Private fictional request\nPlease review the locality" };
  const { submission } = await candidate.submitCatalogue(input);
  assert.equal(submission.status, "pending");
  assert.equal(submission.context, "Fictional locality\nExample village");
  assert.equal(submission.note, input.note);
  assert.equal((await outsider.listCatalogueSubmissions()).total, 0);
  assert.ok(!(await outsider.listParivaars()).items.some(item => item.name === input.name));
  const queue = await reviewer.listCatalogueReview({ status: "pending", limit: 20, offset: 0 });
  assert.equal(queue.items[0].id, submission.id);
  assert.equal(queue.items[0].requester.id, "aarav");
  const approved = await reviewer.decideCatalogue(submission.id, { action: "create", context: "Reviewed fictional locality\nExample village", note: "Reviewed fictional locality\r\nApproved display spelling" });
  assert.equal(approved.submission.decision.note, "Reviewed fictional locality\nApproved display spelling");
  const entryId = approved.submission.decision.entryId;
  await candidate.refreshCatalogue();
  const entry = candidate.getSnapshot().parivaars.find(item => item.id === entryId);
  assert.equal(catalogueLabel(entry, "hi"), input.nameHi);
  assert.equal(entry.context, "Reviewed fictional locality\nExample village");
  assert.equal((await candidate.listCatalogueSubmissions()).items[0].status, "approved");

  const profile = candidate.getSnapshot().represented[0].profile;
  const saved = await candidate.saveProfile({ ...profile, family: entry.name, branches: { ...profile.branches, dada: entry.name }, familyIds: { ...profile.familyIds, dada: entryId } }, profile.id);
  assert.equal(saved.profile.familyIds.dada, entryId);
  assert.equal(candidate.getSnapshot().represented[0].profile.family, input.name);
  await outsider.search({ family: entryId });
  assert.ok(outsider.getSnapshot().profiles.some(item => item.id === profile.id));
  await outsider.search({ q: input.nameHi });
  assert.ok(outsider.getSnapshot().profiles.some(item => item.id === profile.id));

  const aliasRequest = await candidate.submitCatalogue({ name: "Example Orchrd", targetEntryId: entryId, note: "Fictional spelling variant" });
  await reviewer.decideCatalogue(aliasRequest.submission.id, { action: "alias", entryId, note: "Approved spelling for the same fictional group" });
  await outsider.refreshCatalogue();
  assert.equal(suggestParivaars(outsider.getSnapshot().parivaars, "Example Orchrd")[0].id, entryId);
  await outsider.search({ family: "Example Orchrd" });
  assert.ok(outsider.getSnapshot().profiles.some(item => item.id === profile.id));
  assert.ok(!JSON.stringify(outsider.getSnapshot()).includes(input.note));

  api.store.catalogue.setReviewer("kavya", false);
  await assert.rejects(reviewer.listCatalogueReview(), { status: 403 });
  assert.equal(reviewer.getSnapshot().catalogueReviewer, false);
  await candidate.logout();
  assert.equal(candidate.getSnapshot().account, null);
  assert.deepEqual(candidate.getSnapshot().parivaars, []);
});
