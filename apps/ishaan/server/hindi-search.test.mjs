import test from "node:test";
import assert from "node:assert/strict";
import { IshaanStore, DEMO_MEMBERS } from "./store.mjs";

test("Hindi displayed labels remain searchable without bypassing family visibility or changing source names", (t) => {
  const store = new IshaanStore({ allowDevAuth: true, seed: true });
  t.after(() => store.close());
  const challenge = store.requestOtp({ phone: DEMO_MEMBERS.find((member) => member.id === "aarav").phone });
  const token = store.verifyOtp({ challengeId: challenge.challengeId, code: challenge.devCode, name: "Fictional Tester" }).token;
  assert.ok(store.listProfiles("aarav", { q: "अनन्या" }).items.some((person) => person.id === "ISH-1002"));
  const found = store.family.listPeople(token, { q: "अनन्या" });
  assert.equal(found.total, 1);
  assert.equal(found.items[0].name, "Ananya Jain");
  assert.ok(store.family.listPeople(token, { q: "पुणे" }).items.some((person) => person.candidateId === "ISH-1002"));
  store.updateProfile("ananya", "ISH-1002", { status: "paused" });
  assert.equal(store.family.listPeople(token, { q: "अनन्या" }).total, 0);
  assert.ok(!store.family.listPeople(token, { q: "पुणे" }).items.some((person) => person.candidateId === "ISH-1002"));
});
