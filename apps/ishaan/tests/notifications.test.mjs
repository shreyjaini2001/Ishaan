import test from "node:test";
import assert from "node:assert/strict";
import { createInitialState, sendPing, respond } from "../src/domain.mjs";
import { demoNotifications, markDemoNotificationRead } from "../src/notifications.mjs";

const sent = () => sendPing(createInitialState(), {
  recipientId: "ananya", toCandidateId: "ISH-1002", templateId: "interest",
  requestId: "fictional-private-interest", now: "2026-12-19T12:00:00Z",
});

test("demo notifications preserve private candidate audiences and exclude own actions", () => {
  const state = sent();
  assert.equal(demoNotifications(state, "aarav").items.length, 0);
  assert.equal(demoNotifications(state, "ananya").items.length, 1);
  for (const account of ["suresh", "rekha", "neeta", "kavya", "steward"])
    assert.equal(demoNotifications(state, account).unreadCount, 0);
});

test("demo notification reads belong only to the account that viewed them and survive state serialization", () => {
  const state = { ...sent(), activeAccountId: "ananya" };
  const id = demoNotifications(state).items[0].id;
  const read = markDemoNotificationRead(state, id);
  assert.equal(demoNotifications(JSON.parse(JSON.stringify(read))).unreadCount, 0);
  assert.deepEqual(markDemoNotificationRead(read, id), read);
  assert.throws(() => markDemoNotificationRead({ ...read, activeAccountId: "kavya" }, id));
});

test("demo replies notify only other existing participants and changing a response creates a new unread event", () => {
  const initial = { ...sent(), activeAccountId: "ananya" };
  const replied = { ...respond(initial, initial.pings[0].id, "interested"), activeAccountId: "aarav" };
  const event = demoNotifications(replied).items[0];
  assert.equal(event.type, "response");
  assert.equal(event.actorName, "Ananya Jain");
  assert.equal(event.actorRelation, "self");
  const read = markDemoNotificationRead(replied, event.id);
  assert.equal(demoNotifications(read).unreadCount, 0);
  const changed = respond({ ...read, activeAccountId: "ananya" }, initial.pings[0].id, "later");
  assert.equal(demoNotifications(changed, "aarav").unreadCount, 1);
  assert.equal(demoNotifications(changed, "neeta").items.length, 0);
});

test("representative interest activity reaches both candidates and the named recipient, never unrelated relatives", () => {
  const initial = { ...createInitialState(), activeAccountId: "suresh" };
  const state = sendPing(initial, { recipientId: "neeta", toCandidateId: "ISH-1002", templateId: "interest", requestId: "fictional-family-interest" });
  for (const account of ["aarav", "ananya", "neeta"]) {
    assert.equal(demoNotifications(state, account).items[0].actorName, "Suresh Jain");
    assert.equal(demoNotifications(state, account).items[0].actorRelation, "father");
  }
  assert.equal(demoNotifications(state, "rekha").items.length, 0);
  assert.equal(demoNotifications(state, "suresh").items.length, 0);
});
