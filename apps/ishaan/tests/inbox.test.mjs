import test from "node:test";
import assert from "node:assert/strict";
import { groupInterestPings, pingDirection } from "../src/inbox.mjs";

const ping = (id, from, to, time) => ({ id, fromCandidateId: from, toCandidateId: to, fromCandidateName: `Name ${from}`, toCandidateName: `Name ${to}`, createdAt: time });

test("inbox puts the other candidate first and combines both directions in chronological order", () => {
  const source = [ping("2", "B", "A", 20), ping("1", "A", "B", 10)];
  const [group] = groupInterestPings(source, "A");
  assert.equal(group.primaryId, "B");
  assert.equal(group.secondaryId, "A");
  assert.deepEqual(group.pings.map((p) => p.id), ["1", "2"]);
  assert.deepEqual(source.map((p) => p.id), ["2", "1"]);
  assert.equal(pingDirection(group.pings[0], group.representedCandidateId), "outgoing");
  assert.equal(pingDirection(group.pings[1], group.representedCandidateId), "incoming");
});

test("inbox does not mix two represented candidates contacting the same other candidate", () => {
  const result = groupInterestPings([ping("1", "A", "B", 10), ping("2", "C", "B", 20)], "A");
  assert.equal(result.length, 2);
  assert.equal(result[0].representedCandidateId, null);
  assert.deepEqual(result[0].candidateIds, ["B", "C"]);
  assert.equal(pingDirection(result[0].pings[0], null), "exchange");
  assert.equal(result[1].primaryId, "B");
});

test("grouping preserves exactly the supplied authorized projections without adding messages or recipients", () => {
  const authorized = { ...ping("allowed", "A", "B", "2026-12-20T12:00:00Z"), audience: ["owner-a", "owner-b"], senderId: "owner-a" };
  const [group] = groupInterestPings([authorized], "A", { B: "Current B" });
  assert.equal(group.primaryName, "Current B");
  assert.equal(group.pings[0], authorized);
  assert.deepEqual(group.pings[0].audience, ["owner-a", "owner-b"]);
  assert.deepEqual(groupInterestPings([], "A"), []);
});
