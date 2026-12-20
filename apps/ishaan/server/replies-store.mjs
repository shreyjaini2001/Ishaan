import { randomUUID } from "node:crypto";
import { getReplyContext, sendShortReply, closeReplyConversation, normalizeShortReply, replyDayStart } from "../src/replies.mjs";
import { fail, object, text, requestKey } from "./validation.mjs";

export function migrateReplies(store) {
  store.db.exec(`
    CREATE TABLE reply_threads (
      ping_id TEXT PRIMARY KEY REFERENCES pings(id),
      closed_by TEXT NOT NULL REFERENCES accounts(id),
      closed_from_candidate_id TEXT NOT NULL REFERENCES profiles(id),
      closed_at INTEGER NOT NULL,
      FOREIGN KEY(ping_id,closed_by) REFERENCES ping_audience(ping_id,account_id)
    ) STRICT;
    CREATE TABLE ping_replies (
      id TEXT PRIMARY KEY,
      ping_id TEXT NOT NULL REFERENCES pings(id),
      sender_id TEXT NOT NULL REFERENCES accounts(id),
      from_candidate_id TEXT NOT NULL REFERENCES profiles(id),
      to_candidate_id TEXT NOT NULL REFERENCES profiles(id),
      data TEXT NOT NULL CHECK(json_valid(data)),
      created_at INTEGER NOT NULL,
      FOREIGN KEY(ping_id,sender_id) REFERENCES ping_audience(ping_id,account_id),
      CHECK(from_candidate_id != to_candidate_id)
    ) STRICT;
    CREATE INDEX replies_by_anchor ON ping_replies(ping_id,created_at);
    CREATE INDEX replies_daily_quota ON ping_replies(from_candidate_id,to_candidate_id,created_at);
    PRAGMA user_version = 6;
  `);
}
const parse = value => JSON.parse(value);
function domain(fn) {
  try { return fn(); } catch (error) {
    const code = error.message;
    const status = code === "not_found" ? 404 : code === "permission" ? 403 : ["reply_invalid_body", "validation", "invalid", "idempotency_key_required"].includes(code) ? 400 : 409;
    fail(status, code);
  }
}
function pagination(query) {
  object(query, ["limit", "offset"]);
  const number = (value, fallback, min, max) => {
    if (value === undefined) return fallback;
    if ((typeof value !== "number" && typeof value !== "string") || !/^\d+$/.test(String(value))) fail(400, "validation", ["pagination"]);
    const result = Number(value);
    if (!Number.isSafeInteger(result) || result < min || result > max) fail(400, "validation", ["pagination"]);
    return result;
  };
  return { limit: number(query.limit, 50, 1, 100), offset: number(query.offset, 0, 0, 100000) };
}

export class RepliesStore {
  constructor(store) { this.store = store; }

  // Internal, deliberately scoped to one pair. Audience authorization precedes
  // all counts/rows, and quota reads use the indexed pair/day window.
  state(actorId, pingId, now) {
    const db = this.store.db;
    const row = db.prepare("SELECT p.data,r.data AS response FROM ping_audience a JOIN pings p ON p.id=a.ping_id LEFT JOIN ping_responses r ON r.ping_id=p.id WHERE a.account_id=? AND p.id=?").get(actorId, pingId);
    if (!row) fail(404, "not_found");
    const ping = parse(row.data), start = replyDayStart(now), end = start + 86400000;
    const closed = db.prepare("SELECT * FROM reply_threads WHERE ping_id=?").get(pingId);
    return {
      activeAccountId: actorId,
      accounts: db.prepare("SELECT a.id,a.name,a.candidate_id AS candidateId FROM accounts a JOIN ping_audience p ON p.account_id=a.id WHERE p.ping_id=?").all(pingId),
      profiles: db.prepare("SELECT data FROM profiles WHERE id IN (?,?)").all(ping.fromCandidateId, ping.toCandidateId).map(item => parse(item.data)),
      grants: db.prepare("SELECT g.id,g.account_id AS accountId,g.candidate_id AS candidateId,g.relation,g.relation_details AS relationDetails,g.level,g.status FROM grants g JOIN ping_audience a ON a.account_id=g.account_id WHERE a.ping_id=? AND g.candidate_id IN (?,?)").all(pingId, ping.fromCandidateId, ping.toCandidateId),
      pings: db.prepare("SELECT data FROM pings WHERE (from_candidate_id=? AND to_candidate_id=?) OR (from_candidate_id=? AND to_candidate_id=?)").all(ping.fromCandidateId, ping.toCandidateId, ping.toCandidateId, ping.fromCandidateId).map(item => parse(item.data)),
      responses: row.response ? [parse(row.response)] : [],
      blockedPairs: db.prepare("SELECT pair_key FROM pair_blocks WHERE pair_key=?").all([ping.fromCandidateId, ping.toCandidateId].sort().join("|")).map(item => item.pair_key),
      shortReplies: db.prepare("SELECT ping_id AS pingId,from_candidate_id AS fromCandidateId,created_at AS createdAt FROM ping_replies WHERE ((from_candidate_id=? AND to_candidate_id=?) OR (from_candidate_id=? AND to_candidate_id=?)) AND created_at>=? AND created_at<?").all(ping.fromCandidateId, ping.toCandidateId, ping.toCandidateId, ping.fromCandidateId, start, end),
      closedReplyThreads: closed ? { [pingId]: { closedBy: closed.closed_by, closedAt: new Date(closed.closed_at).toISOString() } } : {},
    };
  }

  list(token, pingId, query = {}) {
    const { limit, offset } = pagination(query), store = this.store;
    return store.transaction(() => {
      const actorId = store.authenticate(token), state = this.state(actorId, pingId, store.now());
      const context = domain(() => getReplyContext(state, pingId, actorId, store.now()));
      const total = store.db.prepare("SELECT count(*) AS n FROM ping_replies WHERE ping_id=?").get(pingId).n;
      const items = store.db.prepare("SELECT data FROM ping_replies WHERE ping_id=? ORDER BY created_at,rowid LIMIT ? OFFSET ?").all(pingId, limit, offset).map(row => parse(row.data));
      return { items, total, limit, offset, context };
    }, { readOnly: true });
  }

  send(token, pingId, input, key) {
    object(input, ["fromCandidateId", "body"]);
    const fromCandidateId = text(input.fromCandidateId, "fromCandidateId", { required: true });
    const body = domain(() => normalizeShortReply(input.body));
    key = requestKey(key);
    const store = this.store;
    return store.transaction(() => {
      const actorId = store.authenticate(token), now = store.now(), state = this.state(actorId, pingId, now);
      const context = domain(() => getReplyContext(state, pingId, actorId, now)), side = context.sides.find(item => item.candidateId === fromCandidateId);
      if (!side) fail(403, "permission");
      // Reauthorize even on a cache hit. A successful last-quota retry is allowed;
      // closed/revoked/paused/changed-response conversations never replay a write.
      if (!side.canSend && side.reason !== "reply_daily_limit") fail(409, side.reason);
      const result = store.idempotent(actorId, key, "shortReply", { pingId, fromCandidateId, body }, () => {
        const next = domain(() => sendShortReply(state, { pingId, fromCandidateId, body, requestId: randomUUID(), now }));
        const { requestId, ...message } = next.shortReplies.at(-1);
        const anchor = state.pings.find(item => item.id === pingId);
        const toCandidateId = fromCandidateId === anchor.fromCandidateId ? anchor.toCandidateId : anchor.fromCandidateId;
        store.db.prepare("INSERT INTO ping_replies(id,ping_id,sender_id,from_candidate_id,to_candidate_id,data,created_at) VALUES (?,?,?,?,?,?,?)").run(message.id, pingId, actorId, fromCandidateId, toCandidateId, JSON.stringify(message), now);
        return { id: message.id };
      });
      const message = parse(store.db.prepare("SELECT data FROM ping_replies WHERE id=? AND ping_id=?").get(result.id, pingId).data);
      return { message, context: domain(() => getReplyContext(this.state(actorId, pingId, now), pingId, actorId, now)) };
    });
  }

  close(token, pingId, input) {
    object(input, ["fromCandidateId"]);
    const fromCandidateId = text(input.fromCandidateId, "fromCandidateId", { required: true }), store = this.store;
    return store.transaction(() => {
      const actorId = store.authenticate(token), now = store.now(), state = this.state(actorId, pingId, now);
      const next = domain(() => closeReplyConversation(state, { pingId, fromCandidateId, now }));
      if (next !== state) store.db.prepare("INSERT INTO reply_threads(ping_id,closed_by,closed_from_candidate_id,closed_at) VALUES (?,?,?,?)").run(pingId, actorId, fromCandidateId, now);
      return { context: domain(() => getReplyContext(next, pingId, actorId, now)) };
    });
  }
}
