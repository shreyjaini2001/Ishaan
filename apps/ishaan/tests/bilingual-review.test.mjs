import test from "node:test";
import assert from "node:assert/strict";
import { createInitialState, sendPing, visiblePings, decideGrant } from "../src/domain.mjs";
import { groupInterestPings, pingDirection } from "../src/inbox.mjs";
import { displayText } from "../src/display.mjs";

const as = (state, account, candidate) => ({ ...state, activeAccountId: account, representedCandidateId: candidate });
const send = (state, id, to, recipient, minute) => sendPing(state, {
  requestId: id, toCandidateId: to, recipientId: recipient, templateId: "interest",
  now: `2026-12-20T12:${String(minute).padStart(2, "0")}:00.000Z`,
});

function familyExchanges() {
  let state = createInitialState();
  state.grants.push({ id: "fictional-second-help", accountId: "suresh", candidateId: "ISH-1006", relation: "mama", level: "full", status: "approved" });
  state = send(as(state, "aarav", "ISH-1001"), "private-a", "ISH-1002", "ananya", 1);
  state = send(as(state, "suresh", "ISH-1001"), "family-a", "ISH-1002", "neeta", 2);
  state = send(as(state, "suresh", "ISH-1006"), "family-d", "ISH-1002", "ananya", 3);
  return send(as(state, "ananya", "ISH-1002"), "reply-d", "ISH-1006", "suresh", 4);
}

test("independent inbox journey keeps each candidate pair separate when one relative helps two candidates", () => {
  const state = familyExchanges();
  const helperView = groupInterestPings(visiblePings(state, "suresh"), "ISH-1001");
  assert.equal(helperView.length, 2);
  assert.deepEqual(helperView.flatMap((group) => group.pings.map((ping) => ping.id)).sort(), ["family-a", "family-d", "reply-d"]);
  assert.equal(helperView[0].representedCandidateId, null);
  assert.deepEqual(new Set([helperView[0].primaryName, helperView[0].secondaryName]), new Set(["Ananya Jain", "Dev Jain"]));
  assert.deepEqual(helperView[0].pings.map((ping) => ping.id), ["family-d", "reply-d"]);
  assert.equal(helperView[1].primaryName, "Ananya Jain");
  assert.equal(helperView[1].secondaryName, "Aarav Jain");
  assert.equal(pingDirection(helperView[1].pings[0], helperView[1].representedCandidateId), "outgoing");
  assert.equal(displayText(helperView[1].primaryName, "hi"), "अनन्या जैन");

  const revoked = decideGrant(as(state, "dev", "ISH-1006"), "fictional-second-help", "full", "revoked");
  const historical = groupInterestPings(visiblePings(revoked, "suresh"), "ISH-1001");
  assert.equal(historical[0].representedCandidateId, null);
  assert.deepEqual(historical[0].pings.map((ping) => ping.id), ["family-d", "reply-d"]);
  assert.equal(pingDirection(historical[0].pings[0], historical[0].representedCandidateId), "exchange");
});

test("independent candidate journey groups private and family messages without widening either audience", () => {
  const state = familyExchanges();
  const [candidateView] = groupInterestPings(visiblePings(state, "aarav"), "ISH-1001");
  assert.equal(candidateView.primaryName, "Ananya Jain");
  assert.deepEqual(candidateView.pings.map((ping) => ping.id), ["private-a", "family-a"]);
  assert.deepEqual(candidateView.pings[0].audience, ["aarav", "ananya"]);
  assert.deepEqual(candidateView.pings[1].audience, ["suresh", "neeta", "aarav", "ananya"]);
  assert.deepEqual(groupInterestPings(visiblePings(state, "rekha"), "ISH-1001"), []);
  assert.deepEqual(groupInterestPings(visiblePings(state, "kavya"), "ISH-1003"), []);
  const recipientView = groupInterestPings(visiblePings(state, "neeta"), "ISH-1002");
  assert.equal(recipientView.length, 1);
  assert.equal(recipientView[0].primaryName, "Aarav Jain");
  assert.deepEqual(recipientView[0].pings.map((ping) => ping.id), ["family-a"]);
  assert.equal(pingDirection(recipientView[0].pings[0], recipientView[0].representedCandidateId), "incoming");
});
