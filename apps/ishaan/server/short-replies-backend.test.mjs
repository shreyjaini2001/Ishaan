import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IshaanStore, DEMO_MEMBERS, SCHEMA_VERSION } from "./store.mjs";
import { createInitialState, sendPing, respond } from "../src/domain.mjs";
import { getReplyContext, sendShortReply, closeReplyConversation, listShortReplies, normalizeShortReply } from "../src/replies.mjs";

const from = "ISH-1001", to = "ISH-1002";
const bad = code => error => (error.code ?? error.message) === code;
function login(store, id) {
  const otp = store.requestOtp({ phone: DEMO_MEMBERS.find(member => member.id === id).phone });
  return store.verifyOtp({ challengeId: otp.challengeId, code: otp.devCode, name: "Fictional Member" }).token;
}
function setup(t, options = {}) {
  const store = new IshaanStore({ seed: true, allowDevAuth: true, ...options });
  t.after(() => store.close());
  const tokens = Object.fromEntries(["aarav", "ananya", "suresh", "neeta", "rekha", "kavya"].map(id => [id, login(store, id)]));
  const ping = (key, sender = "aarav", recipient = "ananya", templateId = "interest") => store.send(sender, { fromCandidateId: from, toCandidateId: to, recipientId: recipient, templateId }, key).ping;
  return { store, tokens, ping };
}

test("each introduction requires its own explicit latest interested response", t => {
  const { store, tokens, ping } = setup(t);
  const anchors = ["interest", "call", "contact"].map((template, i) => ping(`reply_template_${i}`, "aarav", "ananya", template));
  for (const [i, anchor] of anchors.entries()) {
    assert.equal(store.replies.list(tokens.aarav, anchor.id).context.sides[0].reason, "reply_mutual_required");
    assert.throws(() => store.replies.send(tokens.aarav, anchor.id, { fromCandidateId: from, body: "Hello" }, `reply_notyet_${i}`), bad("reply_mutual_required"));
    store.respond("ananya", anchor.id, { response: "interested" });
    const sent = store.replies.send(tokens.aarav, anchor.id, { fromCandidateId: from, body: "नमस्ते।" }, `reply_allowed_${i}`);
    assert.equal(sent.message.body, "नमस्ते।");
    assert.deepEqual(sent.context.audience.map(a => a.id).sort(), ["aarav", "ananya"]);
    if (i < 2) assert.equal(store.replies.list(tokens.aarav, anchors[i + 1].id).context.mutual, false);
  }
  store.respond("ananya", anchors[0].id, { response: "later" });
  assert.equal(store.replies.list(tokens.aarav, anchors[0].id).context.sides[0].reason, "reply_mutual_required");
  assert.throws(() => store.replies.send(tokens.aarav, anchors[0].id, { fromCandidateId: from, body: "नमस्ते।" }, "reply_allowed_0"), bad("reply_mutual_required"));
});

test("recipient and sender labels snapshot the actual writer while private anchors exclude all other family", t => {
  const { store, tokens, ping } = setup(t);
  const anchor = ping("reply_representatives", "suresh", "neeta");
  store.respond("neeta", anchor.id, { response: "interested" });
  const text = "Please call this evening.";
  const parent = store.replies.send(tokens.suresh, anchor.id, { fromCandidateId: from, body: text }, "reply_parent_first").message;
  assert.equal(parent.senderName, "Suresh Jain"); assert.equal(parent.relation, "father");
  store.db.prepare("UPDATE grants SET relation='relative',relation_details='Father’s cousin' WHERE id='g1'").run();
  const second = store.replies.send(tokens.suresh, anchor.id, { fromCandidateId: from, body: "Thank you." }, "reply_parent_second").message;
  assert.equal(second.relationDetails, "Father’s cousin");
  assert.equal(store.replies.list(tokens.aarav, anchor.id).items.find(message => message.id === parent.id).relation, "father");
  for (const member of ["aarav", "ananya", "neeta"]) assert.equal(store.replies.list(tokens[member], anchor.id).total, 2);
  for (const member of ["rekha", "kavya"]) assert.throws(() => store.replies.list(tokens[member], anchor.id), bad("not_found"));
  const own = store.replies.send(tokens.ananya, anchor.id, { fromCandidateId: to, body: "Tomorrow works." }, "reply_candidate_owner").message;
  assert.equal(own.senderName, "Ananya Jain"); assert.equal(own.relation, "self");
  assert.throws(() => store.replies.send(tokens.suresh, anchor.id, { fromCandidateId: to, body: "No" }, "reply_wrong_side"), bad("permission"));
});

test("revoked audience members retain history but their anchor cannot receive new content", t => {
  const { store, tokens, ping } = setup(t);
  const family = ping("reply_revoke_family", "suresh", "neeta"), privatePing = ping("reply_revoke_private");
  store.respond("ananya", family.id, { response: "interested" });
  store.respond("ananya", privatePing.id, { response: "interested" });
  const input = { fromCandidateId: from, body: "Hello family." };
  store.replies.send(tokens.aarav, family.id, input, "reply_before_revoke");
  store.decideGrant("aarav", "g1", { level: "reader", status: "approved" });
  assert.equal(store.replies.list(tokens.suresh, family.id).total, 1);
  for (const [member, side] of [["aarav", from], ["ananya", to], ["neeta", to], ["suresh", from]]) assert.throws(() => store.replies.send(tokens[member], family.id, { fromCandidateId: side, body: "New" }, `reply_after_${member}`), bad("reply_unavailable"));
  assert.throws(() => store.replies.send(tokens.aarav, family.id, input, "reply_before_revoke"), bad("reply_unavailable"));
  store.replies.send(tokens.aarav, privatePing.id, { fromCandidateId: from, body: "Private conversation." }, "reply_private_unaffected");
  assert.throws(() => store.replies.list(tokens.suresh, privatePing.id), bad("not_found"));
  assert.equal(store.replies.close(tokens.aarav, family.id, { fromCandidateId: from }).context.closed, true);
});

test("pair-side daily budget is shared across anchors and resets at India midnight; quota retries are stable", t => {
  let now = Date.UTC(2026, 11, 20, 18, 29);
  const { store, tokens, ping } = setup(t, { now: () => now });
  const a = ping("reply_quota_a"), b = ping("reply_quota_b", "suresh", "neeta");
  for (const anchor of [a, b]) store.respond("ananya", anchor.id, { response: "interested" });
  for (let i = 0; i < 10; i++) store.replies.send(tokens[i % 2 ? "suresh" : "aarav"], i % 2 ? b.id : a.id, { fromCandidateId: from, body: `Message ${i}` }, `reply_daily_${i}`);
  assert.equal(store.replies.list(tokens.aarav, a.id).context.sides[0].remaining, 0);
  const recovered = store.replies.send(tokens.suresh, b.id, { fromCandidateId: from, body: "Message 9" }, "reply_daily_9");
  assert.equal(recovered.context.sides[0].remaining, 0);
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM ping_replies").get().n, 10);
  assert.throws(() => store.replies.send(tokens.aarav, a.id, { fromCandidateId: from, body: "Extra" }, "reply_daily_extra"), bad("reply_daily_limit"));
  assert.throws(() => store.replies.send(tokens.suresh, b.id, { fromCandidateId: from, body: "Changed" }, "reply_daily_9"), bad("idempotency_conflict"));
  store.replies.send(tokens.ananya, a.id, { fromCandidateId: to, body: "The other side." }, "reply_opposite_side");
  now = Date.UTC(2026, 11, 20, 18, 30);
  assert.equal(store.replies.list(tokens.aarav, a.id).context.sides[0].remaining, 10);
  store.replies.send(tokens.aarav, a.id, { fromCandidateId: from, body: "Next day." }, "reply_next_day");
  assert.equal(store.replies.list(tokens.aarav, a.id).context.sides[0].remaining, 9);
});

test("closed anchors remain closed after interest changes and notifications expose no message body", t => {
  const { store, tokens, ping } = setup(t), anchor = ping("reply_close_anchor");
  store.respond("ananya", anchor.id, { response: "interested" });
  const sent = store.replies.send(tokens.aarav, anchor.id, { fromCandidateId: from, body: "Private message body." }, "reply_close_message");
  const event = store.notifications.list(tokens.ananya).items.find(item => item.type === "message");
  assert.equal(event.id, `message:${sent.message.id}`);
  assert.equal(event.actorName, "Aarav Jain"); assert.equal(event.actorRelation, "self");
  assert.equal(JSON.stringify(event).includes("Private message body."), false);
  assert.equal(store.notifications.list(tokens.aarav).items.some(item => item.type === "message"), false);
  assert.equal(store.notifications.list(tokens.suresh).total, 0);
  store.notifications.markRead(tokens.ananya, event.id, {});
  assert.equal(store.notifications.list(tokens.ananya).items.find(item => item.id === event.id).read, true);
  assert.equal(store.replies.close(tokens.aarav, anchor.id, { fromCandidateId: from }).context.closed, true);
  store.replies.close(tokens.aarav, anchor.id, { fromCandidateId: from });
  store.respond("ananya", anchor.id, { response: "later" }); store.respond("ananya", anchor.id, { response: "interested" });
  assert.throws(() => store.replies.send(tokens.ananya, anchor.id, { fromCandidateId: to, body: "New" }, "reply_after_close"), bad("reply_closed"));
  assert.equal(store.replies.list(tokens.ananya, anchor.id).total, 1);
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM reply_threads").get().n, 1);
});

test("plain text normalizes NFC and line endings, counts Unicode code points and retains Hindi joiners", () => {
  assert.equal(normalizeShortReply("  cafe\u0301\r\nनमस्ते  "), "café\nनमस्ते");
  assert.equal(normalizeShortReply("क्\u200dष क्\u200cष"), "क्\u200dष क्\u200cष");
  assert.equal([...normalizeShortReply("😀".repeat(300))].length, 300);
  for (const body of ["", " \n ", "😀".repeat(301), "Hi\u202e", "Hi\u2066", "Hi\u0000", "Hi\u0085", "Hi\tthere", "\tHi", "Hi\ud800", 42, null]) assert.throws(() => normalizeShortReply(body), bad("reply_invalid_body"));
  assert.equal(normalizeShortReply("<script>plain text</script>"), "<script>plain text</script>");
});

test("demo rules use the same audience, current eligibility, attribution and terminal closure", () => {
  let state = createInitialState();
  state = sendPing(state, { recipientId: "ananya", toCandidateId: to, templateId: "interest", requestId: "demo_reply_anchor" });
  const id = state.pings.at(-1).id;
  assert.equal(getReplyContext(state, id).mutual, false);
  state = respond({ ...state, activeAccountId: "ananya" }, id, "interested");
  state = { ...state, activeAccountId: "aarav" };
  state = sendShortReply(state, { pingId: id, fromCandidateId: from, body: "Hello", requestId: "demo_reply_message" });
  assert.equal(listShortReplies(state, id).items[0].senderName, "Aarav Jain");
  assert.equal(sendShortReply(state, { pingId: id, fromCandidateId: from, body: "Hello", requestId: "demo_reply_message" }), state);
  assert.throws(() => listShortReplies({ ...state, activeAccountId: "suresh" }, id), bad("not_found"));
  state = closeReplyConversation(state, { pingId: id, fromCandidateId: from });
  assert.throws(() => sendShortReply(state, { pingId: id, fromCandidateId: from, body: "Hello", requestId: "demo_reply_message" }), bad("reply_closed"));
});

test("schema five migration preserves introductions and persists replies, receipts and closure", () => {
  const directory = mkdtempSync(join(tmpdir(), "ishaan-replies-")), dbPath = join(directory, "test.sqlite");
  let store = new IshaanStore({ dbPath, seed: true, allowDevAuth: true });
  try {
    const token = login(store, "aarav"), recipient = login(store, "ananya");
    const anchor = store.send("aarav", { fromCandidateId: from, toCandidateId: to, recipientId: "ananya", templateId: "interest" }, "reply_migration_anchor").ping;
    store.respond("ananya", anchor.id, { response: "interested" });
    store.db.exec("DROP TABLE biodata_publications; DROP TABLE biodata_documents; DROP TABLE support_requests; DROP TABLE matchmaker_role_audit; DROP TABLE matchmaker_grants; DROP TABLE catalogue_decisions; DROP TABLE catalogue_submissions; DROP TABLE catalogue_reviewer_audit; DROP TABLE catalogue_reviewers; DROP TABLE parivaar_labels; DROP TABLE parivaar_entries; DROP TABLE ping_replies; DROP TABLE reply_threads; PRAGMA user_version=5;");
    store.close(); store = new IshaanStore({ dbPath, allowDevAuth: true });
    assert.equal(store.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
    const message = store.replies.send(token, anchor.id, { fromCandidateId: from, body: "Stored reply." }, "reply_migration_message").message;
    store.notifications.markRead(recipient, `message:${message.id}`, {});
    store.replies.close(token, anchor.id, { fromCandidateId: from });
    store.close(); store = new IshaanStore({ dbPath, allowDevAuth: true });
    const result = store.replies.list(recipient, anchor.id);
    assert.equal(result.items[0].id, message.id); assert.equal(result.context.closed, true);
    assert.equal(store.notifications.list(recipient).items.find(item => item.id === `message:${message.id}`).read, true);
    assert.equal(store.db.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});
