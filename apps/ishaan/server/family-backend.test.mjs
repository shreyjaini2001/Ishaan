import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { IshaanStore, DEMO_MEMBERS } from "./store.mjs";

function setup(t) {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  t.after(() => store.close());
  const token = (id) => {
    const challenge = store.requestOtp({ phone: DEMO_MEMBERS.find((member) => member.id === id).phone });
    return store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional Test Member" }).token;
  };
  const candidate = (id) => store.db.prepare("SELECT id FROM family_people WHERE candidate_id=?").get(id).id;
  const relative = (session, name = "Fictional Relative", candidateId = "ISH-1001") => store.family.createPerson(session,
    { originCandidateId: candidateId, name, city: "Pune", lifeStatus: "unknown" }, randomUUID()).person;
  const report = (session, fromPersonId, toPersonId, relation, options = {}) => store.family.createRelationship(session,
    { originCandidateId: "ISH-1001", fromPersonId, toPersonId, relation, ...options }, randomUUID()).relationship;
  return { store, family: store.family, token, candidate, relative, report };
}
function fails(code, fn) { assert.throws(fn, (error) => error.code === code); }

test("candidate people project current profile fields without importing inferred parent or spouse links", (t) => {
  const { store, family, token, candidate } = setup(t), owner = token("aarav");
  const id = candidate("ISH-1001"), initial = family.getPerson(owner, id);
  assert.equal(initial.relationships.length, 0);
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM family_relationships").get().n, 0);
  store.updateProfile("aarav", "ISH-1001", { name: "Fictional Revised Name", city: "Jaipur" });
  assert.equal(candidate("ISH-1001"), id);
  assert.equal(family.getPerson(owner, id).person.name, "Fictional Revised Name");
  assert.equal(family.listPeople(owner, { q: "Jaipur", candidateId: "ISH-1001" }).items[0].id, id);
  fails("candidate_profile_required", () => family.updatePerson(owner, id, { lifeStatus: "deceased" }));
  fails("candidate_profile_required", () => family.updatePerson(owner, id, { action: "withdraw" }));
});

test("reported parent facts reject ancestry cycles but permit explicit spouses without parentage", (t) => {
  const { family, token, candidate, relative, report } = setup(t), owner = token("aarav");
  const child = candidate("ISH-1001"), parent = relative(owner), ancestor = relative(owner, "Fictional Ancestor");
  report(owner, child, parent.id, "mother", { parentKind: "adoptive" });
  const parentLink = report(owner, parent.id, ancestor.id, "parent");
  fails("family_cycle", () => report(owner, ancestor.id, child, "father"));
  fails("same_person", () => report(owner, child, child, "parent"));
  const spouse = relative(owner, "Fictional Spouse");
  report(owner, parent.id, spouse.id, "spouse");
  report(owner, parent.id, ancestor.id, "spouse");
  const path = family.findPath(owner, { from: child, to: spouse.id, includeReported: "true" });
  assert.deepEqual(path.steps.map((step) => step.relation), ["mother", "spouse"]);
  assert.deepEqual(path.steps.map((step) => step.parentKind), ["adoptive", "unknown"]);
  assert.equal(family.findPath(owner, { from: child, to: spouse.id }).status, "not_found");
  family.decideRelationship(owner, parentLink.id, { action: "dispute" });
  assert.equal(report(owner, ancestor.id, child, "father").status, "reported");
});

test("only two endpoint candidates confirm, and disputed reports remain excluded until withdrawn", (t) => {
  const { family, token, candidate, report } = setup(t);
  const first = token("aarav"), second = token("ananya"), manager = token("suresh");
  const from = candidate("ISH-1001"), to = candidate("ISH-1002");
  const row = report(manager, from, to, "sibling");
  assert.equal(row.contributor.name, "Suresh Jain");
  assert.deepEqual(row.confirmations, []);
  fails("permission", () => family.decideRelationship(manager, row.id, { action: "confirm" }));
  assert.equal(family.decideRelationship(first, row.id, { action: "confirm" }).relationship.status, "reported");
  assert.equal(family.decideRelationship(first, row.id, { action: "confirm" }).relationship.confirmations.length, 1);
  const confirmed = family.decideRelationship(second, row.id, { action: "confirm" }).relationship;
  assert.equal(confirmed.status, "confirmed");
  assert.equal(family.findPath(first, { from, to }).status, "found");
  family.decideRelationship(second, row.id, { action: "dispute" });
  fails("relationship_terminal", () => family.decideRelationship(first, row.id, { action: "confirm" }));
  assert.equal(family.findPath(first, { from, to, includeReported: "true", includeSocial: "true" }).status, "not_found");
  assert.equal(family.decideRelationship(manager, row.id, { action: "withdraw" }).relationship.status, "withdrawn");
  fails("relationship_terminal", () => family.decideRelationship(first, row.id, { action: "dispute" }));
  assert.equal(family.getPerson(first, from).relationships[0].status, "withdrawn");
});

test("retries and symmetric duplicate detection retain one report and use current authority", (t) => {
  const { store, family, token, candidate } = setup(t), owner = token("aarav"), manager = token("suresh");
  const input = { originCandidateId: "ISH-1001", name: "Fictional Retry Relative", city: "", lifeStatus: "deceased" };
  const person = family.createPerson(manager, input, "person-create-one").person;
  assert.equal(family.createPerson(manager, input, "person-create-one").person.id, person.id);
  fails("idempotency_conflict", () => family.createPerson(manager, { ...input, name: "Changed" }, "person-create-one"));
  const link = { originCandidateId: "ISH-1001", fromPersonId: candidate("ISH-1001"), toPersonId: person.id, relation: "spouse" };
  const report = family.createRelationship(manager, link, "relationship-one").relationship;
  assert.equal(family.createRelationship(manager, link, "relationship-one").relationship.id, report.id);
  fails("family_relationship_exists", () => family.createRelationship(owner, { ...link, fromPersonId: person.id, toPersonId: link.fromPersonId }, "relationship-two"));
  store.decideGrant("aarav", "g1", { status: "approved", level: "reader" });
  fails("permission", () => family.createPerson(manager, input, "person-create-one"));
  fails("permission", () => family.createRelationship(manager, link, "relationship-one"));
  assert.equal(family.getPerson(manager, person.id).person.canEdit, false);
  family.updatePerson(owner, person.id, { action: "withdraw" });
  fails("not_found", () => family.getPerson(owner, person.id));
  assert.equal(family.getPerson(owner, candidate("ISH-1001")).relationships.length, 0);
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM family_history WHERE entity_id=?").get(person.id).n, 2);
});

test("paths distinguish social introductions, reverse parent direction, and missing intermediates", (t) => {
  const { family, token, candidate, relative, report } = setup(t), owner = token("aarav");
  const start = candidate("ISH-1001"), parent = relative(owner), friend = relative(owner, "Fictional Family Friend");
  report(owner, start, parent.id, "father", { parentKind: "step" });
  report(owner, parent.id, friend.id, "friend");
  report(owner, start, friend.id, "extended", { detail: "Reported cousin through an unspecified branch" });
  assert.equal(family.findPath(owner, { from: start, to: friend.id, includeReported: "true" }).status, "not_found");
  const path = family.findPath(owner, { from: friend.id, to: start, includeReported: "true", includeSocial: "true" });
  assert.equal(path.status, "found");
  assert.deepEqual(path.steps.map((step) => [step.direction, step.kind]), [["reverse", "social"], ["reverse", "family"]]);
  assert.deepEqual(path.people.map((person) => person.id), [friend.id, parent.id, start]);
  assert.equal(family.findPath(owner, { from: start, to: start }).steps.length, 0);
  fails("validation", () => family.findPath(owner, { from: start, to: friend.id, includeReported: "yes" }));
});

test("path depth and output pagination remain bounded", (t) => {
  const { family, token, candidate, relative, report } = setup(t), owner = token("aarav");
  const people = [candidate("ISH-1001")];
  for (let i = 0; i < 9; i++) {
    const next = relative(owner, `Fictional Chain ${i}`).id;
    report(owner, people.at(-1), next, "sibling");
    people.push(next);
  }
  const found = family.findPath(owner, { from: people[0], to: people[8], includeReported: "true" });
  assert.equal(found.status, "found");
  assert.equal(found.steps.length, 8);
  const capped = family.findPath(owner, { from: people[0], to: people[9], includeReported: "true" });
  assert.equal(capped.status, "limit");
  assert.deepEqual(capped.people, []);
  assert.ok(capped.limits.visitedPeople <= 200);
  assert.ok(capped.limits.examinedLinks <= 1000);
  assert.equal(family.listPeople(owner, { candidateId: "ISH-1001", limit: "3", offset: "3" }).items.length, 3);
  fails("validation", () => family.listPeople(owner, { limit: "31" }));
});
