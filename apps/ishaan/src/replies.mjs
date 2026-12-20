/** Short, plain-text follow-ups belong to one immutable introduction audience. */
import { can, grantFor, owner, pairKey } from "./domain.mjs";

export const REPLY_MAX_LENGTH = 300;
export const REPLY_DAILY_LIMIT = 10;
const DAY = 86400000, INDIA_OFFSET = 19800000;
const problem = (code) => { throw new Error(code); };
export function replyDayStart(now = new Date()) {
  const timestamp = new Date(now).valueOf();
  if (!Number.isFinite(timestamp)) problem("invalid");
  return Math.floor((timestamp + INDIA_OFFSET) / DAY) * DAY - INDIA_OFFSET;
}
export function normalizeShortReply(value) {
  if (typeof value !== "string" || value.length > 1200) problem("reply_invalid_body");
  const normalized = value.replace(/\r\n?/g, "\n").normalize("NFC"), body = normalized.trim();
  // LF is allowed. Reject controls, directional overrides/isolates, and malformed
  // UTF-16 while retaining the joiners used by Hindi text and emoji sequences.
  if (!body || [...body].length > REPLY_MAX_LENGTH || /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(normalized) || [...normalized].some(character => character.length === 1 && /[\ud800-\udfff]/u.test(character))) problem("reply_invalid_body");
  return body;
}
function anchor(state, pingId, accountId) {
  const ping = state.pings.find(item => item.id === pingId);
  if (!ping || !ping.audience.includes(accountId)) problem("not_found");
  return ping;
}
function historicalSide(state, ping, accountId, candidateId) {
  return (candidateId === ping.fromCandidateId && ping.senderId === accountId) ||
    (candidateId === ping.toCandidateId && ping.recipientId === accountId) || owner(state, candidateId)?.id === accountId;
}
function eligible(state, accountId, candidateId) {
  return state.profiles.some(p => p.id === candidateId && p.status === "active") && can(state, "send", accountId, candidateId);
}
export function getReplyContext(state, pingId, accountId = state.activeAccountId, now = new Date()) {
  const ping = anchor(state, pingId, accountId), closed = !!state.closedReplyThreads?.[pingId];
  const mutual = state.responses.find(item => item.pingId === pingId)?.response === "interested";
  const available = !state.blockedPairs.includes(pairKey(ping.fromCandidateId, ping.toCandidateId)) &&
    eligible(state, ping.senderId, ping.fromCandidateId) && eligible(state, ping.recipientId, ping.toCandidateId);
  const start = replyDayStart(now), end = start + DAY;
  const sides = [ping.fromCandidateId, ping.toCandidateId].filter(id => historicalSide(state, ping, accountId, id)).map(candidateId => {
    const allowed = eligible(state, accountId, candidateId);
    const otherId = candidateId === ping.fromCandidateId ? ping.toCandidateId : ping.fromCandidateId;
    const used = (state.shortReplies ?? []).filter(message => {
      const at = new Date(message.createdAt).valueOf();
      if (message.fromCandidateId !== candidateId || at < start || at >= end) return false;
      const source = state.pings.find(item => item.id === message.pingId);
      return source && [source.fromCandidateId, source.toCandidateId].includes(otherId);
    }).length;
    const remaining = Math.max(0, REPLY_DAILY_LIMIT - used);
    const reason = closed ? "reply_closed" : !allowed || !available ? "reply_unavailable" : !mutual ? "reply_mutual_required" : remaining === 0 ? "reply_daily_limit" : null;
    const candidateName = state.profiles.find(profile => profile.id === candidateId)?.name ?? (candidateId === ping.fromCandidateId ? ping.fromCandidateName : ping.toCandidateName);
    const grant = grantFor(state, accountId, candidateId), isOwner = owner(state, candidateId)?.id === accountId;
    const sender = { id: accountId, name: state.accounts.find(account => account.id === accountId)?.name ?? "", relation: isOwner ? "self" : grant?.relation ?? "member", relationDetails: isOwner ? "" : grant?.relationDetails ?? "", candidateName };
    return { candidateId, candidateName, sender,
      canSend: !reason, canClose: allowed && !closed, reason, remaining };
  });
  return { pingId, mutual, closed, audience: ping.audience.map(id => ({ id, name: state.accounts.find(account => account.id === id)?.name ?? "" })), sides, maxLength: REPLY_MAX_LENGTH, dailyLimit: REPLY_DAILY_LIMIT };
}
export function listShortReplies(state, pingId, { limit = 50, offset = 0, now = new Date() } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 100000) problem("validation");
  const context = getReplyContext(state, pingId, state.activeAccountId, now);
  const messages = (state.shortReplies ?? []).filter(message => message.pingId === pingId);
  return { items: messages.slice(offset, offset + limit).map(({ requestId, ...message }) => message), total: messages.length, limit, offset, context };
}
export function sendShortReply(state, { pingId, fromCandidateId, body: input, requestId, now = new Date() }) {
  const body = normalizeShortReply(input), accountId = state.activeAccountId;
  if (typeof requestId !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(requestId)) problem("idempotency_key_required");
  const context = getReplyContext(state, pingId, accountId, now), side = context.sides.find(item => item.candidateId === fromCandidateId);
  if (!side) problem("permission");
  // A retry may recover its already-stored reply at the quota boundary, but never
  // after closure, revocation, a changed response, or an inactive profile.
  if (!side.canSend && side.reason !== "reply_daily_limit") problem(side.reason);
  const existing = (state.shortReplies ?? []).find(item => item.senderId === accountId && item.requestId === requestId);
  if (existing) {
    if (existing.pingId !== pingId || existing.fromCandidateId !== fromCandidateId || existing.body !== body) problem("idempotency_conflict");
    return state;
  }
  if (!side.canSend) problem(side.reason);
  const message = { id: requestId, requestId, pingId, body, senderId: accountId,
    senderName: side.sender.name, relation: side.sender.relation, relationDetails: side.sender.relationDetails,
    fromCandidateId, fromCandidateName: side.candidateName, createdAt: new Date(now).toISOString() };
  return { ...state, shortReplies: [...(state.shortReplies ?? []), message] };
}
export function closeReplyConversation(state, { pingId, fromCandidateId, now = new Date() }) {
  const context = getReplyContext(state, pingId, state.activeAccountId, now), side = context.sides.find(item => item.candidateId === fromCandidateId);
  if (!side || !eligible(state, state.activeAccountId, fromCandidateId)) problem("permission");
  if (context.closed) return state;
  return { ...state, closedReplyThreads: { ...(state.closedReplyThreads ?? {}), [pingId]: { closedBy: state.activeAccountId, closedAt: new Date(now).toISOString() } } };
}
