import test from "node:test";
import assert from "node:assert/strict";
import { createIshaanServer } from "./http.mjs";
import { createApiClient } from "../src/api-client.mjs";
import { createConnectedSession } from "../src/connected-session.mjs";

test("connected families reuse a relative to record the complete mama-mausi route without assuming missing parents", async (t) => {
  const api = createIshaanServer({ allowDevAuth: true, seed: true });
  t.after(() => api.close());
  const baseUrl = await api.listen(0);
  async function member(phone) {
    const session = createConnectedSession({ client: createApiClient({ baseUrl }) });
    t.after(() => session.dispose());
    const challenge = await session.requestOtp(phone);
    assert.ok(await session.verifyOtp(challenge.devCode, "Fictional Family Member"));
    return session;
  }
  const first = await member("+19995550101"), second = await member("+19995550102");
  const helper = await member("+19995550108");
  const a = (await first.listFamilyPeople({ candidateId: "ISH-1001" })).items[0];
  const b = (await second.listFamilyPeople({ candidateId: "ISH-1002" })).items[0];
  const relative = async (name) => (await helper.createFamilyPerson({
    originCandidateId: "ISH-1001", name, city: "Pune", lifeStatus: "unknown",
  })).person;
  const mother = await relative("Fictional Mother A");
  const mama = await relative("Fictional Mother's Brother");
  const mami = await relative("Fictional Brother's Spouse");
  const otherMother = await relative("Fictional Mother B");
  const report = async (session, originCandidateId, from, to, relation) =>
    (await session.createFamilyRelationship({ originCandidateId, fromPersonId: from.id, toPersonId: to.id, relation })).relationship;
  await report(helper, a.candidateId, a, mother, "mother");
  await report(helper, a.candidateId, mother, mama, "sibling");
  await report(helper, a.candidateId, mama, mami, "spouse");
  const sisters = await report(helper, a.candidateId, mami, otherMother, "sibling");

  const suggestions = await second.listFamilyPeople({ q: "Fictional Mother B" });
  assert.equal(suggestions.items.length, 1);
  assert.equal(suggestions.items[0].id, otherMother.id);
  assert.equal(suggestions.items[0].canEdit, false);
  assert.equal((await second.getFamilyPerson(b.id)).relationships.length, 0);
  await report(second, b.candidateId, b, suggestions.items[0], "mother");

  assert.equal((await first.findFamilyPath({ from: a.id, to: b.id })).status, "not_found");
  const path = await first.findFamilyPath({ from: a.id, to: b.id, includeReported: true });
  assert.equal(path.status, "found");
  assert.deepEqual(path.people.map(p => p.id), [a.id, mother.id, mama.id, mami.id, otherMother.id, b.id]);
  assert.deepEqual(path.steps.map(s => [s.relation, s.direction]), [
    ["mother", "forward"], ["sibling", "forward"], ["spouse", "forward"], ["sibling", "forward"], ["mother", "reverse"],
  ]);
  assert.ok(path.steps.every(s => s.status === "reported" && s.kind === "family"));
  assert.equal((await helper.getFamilyPerson(mami.id)).relationships.length, 2);

  await helper.decideFamilyRelationship(sisters.id, "withdraw");
  assert.equal((await second.findFamilyPath({ from: b.id, to: a.id, includeReported: true })).status, "not_found");
  await first.decideGrant("g1", { level: "full", status: "revoked" });
  await assert.rejects(helper.listFamilyPeople(), { code: "candidate_or_approved_link_required" });
  assert.equal(helper.getSnapshot().membership, "setup");
  assert.deepEqual(helper.getSnapshot().represented, []);
});
