import { randomUUID } from "node:crypto";
import { safeCatalogueText } from "../src/catalogue.mjs";
import { fail, object, oneOf, requestKey } from "./validation.mjs";

export function migrateStaff(store) {
  store.db.exec(`
    CREATE TABLE matchmaker_grants (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id),
      granted_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE matchmaker_role_audit (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      action TEXT NOT NULL CHECK(action IN ('grant','revoke')),
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE support_requests (
      id TEXT PRIMARY KEY,
      requester_id TEXT NOT NULL REFERENCES accounts(id),
      matchmaker_id TEXT NOT NULL REFERENCES accounts(id),
      topic TEXT NOT NULL CHECK(topic IN ('introduction','profile','catalogue','other')),
      body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 500),
      status TEXT NOT NULL CHECK(status IN ('open','resolved')),
      resolution TEXT NOT NULL DEFAULT '' CHECK(length(resolution)<=500),
      created_at INTEGER NOT NULL,
      resolved_at INTEGER,
      CHECK((status='open' AND resolution='' AND resolved_at IS NULL) OR
            (status='resolved' AND length(resolution)>0 AND resolved_at IS NOT NULL))
    ) STRICT;
    CREATE INDEX support_requests_by_requester ON support_requests(requester_id,created_at);
    CREATE INDEX support_requests_by_matchmaker ON support_requests(matchmaker_id,created_at);
    CREATE INDEX open_support_requests_by_requester ON support_requests(requester_id) WHERE status='open';
    PRAGMA user_version = 8;
  `);
}

function plainText(value, field) {
  if (typeof value !== "string" || value.length > 2000) fail(400, "validation", [field]);
  const normalized = value.normalize("NFC").replace(/\r\n?/g, "\n");
  if (!safeCatalogueText(normalized.replace(/\n/g, ""), 500) || [...normalized].length > 500) fail(400, "validation", [field]);
  const result = normalized.trim();
  if (!result) fail(400, "validation", [field]);
  return result;
}
function identifier(value, field) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(value)) fail(400, "validation", [field]);
  return value;
}
function pagination(query) {
  object(query, ["limit", "offset"]);
  const integer = (value, fallback, min, max) => {
    if (value === undefined) return fallback;
    if (!["string", "number"].includes(typeof value) || !/^\d+$/.test(String(value))) fail(400, "validation", ["pagination"]);
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number < min || number > max) fail(400, "validation", ["pagination"]);
    return number;
  };
  return { limit: integer(query.limit, 50, 1, 100), offset: integer(query.offset, 0, 0, 100000) };
}
function projection(row) {
  return {
    id: row.id,
    requester: { id: row.requester_id, name: row.requester_name },
    matchmaker: { id: row.matchmaker_id, name: row.matchmaker_name },
    topic: row.topic,
    body: row.body,
    status: row.status,
    resolution: row.resolution,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}
const selection = `SELECT r.*,a.name AS requester_name,m.name AS matchmaker_name
  FROM support_requests r JOIN accounts a ON a.id=r.requester_id JOIN accounts m ON m.id=r.matchmaker_id`;

/** Explicit support requests, not general access to member profiles or messages. */
export class StaffStore {
  constructor(store) { this.store = store; }
  isMatchmaker(actorId) { return !!this.store.db.prepare("SELECT 1 FROM matchmaker_grants WHERE account_id=?").get(actorId); }
  requireMatchmaker(actorId) { if (!this.isMatchmaker(actorId)) fail(403, "permission"); }
  roles(actorId) {
    return [
      ...(this.store.catalogue.isReviewer(actorId) ? ["catalogue_reviewer"] : []),
      ...(this.isMatchmaker(actorId) ? ["matchmaker"] : []),
    ];
  }
  setMatchmaker(accountId, enabled) {
    this.store.assertDev();
    if (typeof enabled !== "boolean") fail(400, "validation");
    return this.store.transaction(() => {
      this.store.account(accountId);
      if (this.isMatchmaker(accountId) === enabled) return { changed: false };
      if (enabled) this.store.db.prepare("INSERT INTO matchmaker_grants VALUES (?,?)").run(accountId, this.store.now());
      else this.store.db.prepare("DELETE FROM matchmaker_grants WHERE account_id=?").run(accountId);
      this.store.db.prepare("INSERT INTO matchmaker_role_audit VALUES (?,?,?,?)").run(randomUUID(), accountId, enabled ? "grant" : "revoke", this.store.now());
      return { changed: true };
    });
  }
  matchmakers(token, query = {}) {
    object(query, []);
    return this.store.transaction(() => {
      this.store.authenticate(token);
      return { items: this.store.db.prepare("SELECT a.id,a.name FROM matchmaker_grants g JOIN accounts a ON a.id=g.account_id ORDER BY a.name,a.id").all() };
    }, { readOnly: true });
  }
  requests(token, query = {}, staff = false) {
    const { limit, offset } = pagination(query), store = this.store;
    return store.transaction(() => {
      const actorId = store.authenticate(token);
      if (staff) this.requireMatchmaker(actorId);
      const field = staff ? "matchmaker_id" : "requester_id";
      const total = store.db.prepare(`SELECT count(*) AS n FROM support_requests WHERE ${field}=?`).get(actorId).n;
      const rows = store.db.prepare(`${selection} WHERE r.${field}=? ORDER BY r.created_at DESC,r.rowid DESC LIMIT ? OFFSET ?`).all(actorId, limit, offset);
      return { items: rows.map(projection), total, limit, offset };
    }, { readOnly: true });
  }
  submit(token, input, key) {
    object(input, ["matchmakerId", "topic", "body"]);
    const data = {
      matchmakerId: identifier(input.matchmakerId, "matchmakerId"),
      topic: oneOf(input.topic, ["introduction", "profile", "catalogue", "other"], "topic"),
      body: plainText(input.body, "body"),
    };
    key = requestKey(key);
    const store = this.store;
    return store.transaction(() => {
      const actorId = store.authenticate(token);
      // A current recipient grant is required even when a previously delivered
      // request is retried. The requester can always read their own history.
      if (!this.isMatchmaker(data.matchmakerId)) fail(409, "matchmaker_unavailable");
      const result = store.idempotent(actorId, key, "supportSubmit", data, () => {
        const open = store.db.prepare("SELECT count(*) AS n FROM support_requests WHERE requester_id=? AND status='open'").get(actorId).n;
        if (open >= 20) fail(409, "support_pending_limit");
        store.rate(`support:submit:${actorId}`, 10);
        const id = randomUUID();
        store.db.prepare("INSERT INTO support_requests VALUES (?,?,?,?,?,'open','',?,NULL)").run(id, actorId, data.matchmakerId, data.topic, data.body, store.now());
        return { id };
      });
      return { request: projection(store.db.prepare(`${selection} WHERE r.id=? AND r.requester_id=?`).get(result.id, actorId)) };
    });
  }
  resolve(token, id, input, key) {
    object(input, ["note"]);
    const note = plainText(input.note, "note");
    key = requestKey(key);
    const store = this.store;
    return store.transaction(() => {
      const actorId = store.authenticate(token);
      this.requireMatchmaker(actorId);
      const row = store.db.prepare(`${selection} WHERE r.id=? AND r.matchmaker_id=?`).get(id, actorId);
      if (!row) fail(404, "not_found");
      store.idempotent(actorId, key, "supportResolve", { id, note }, () => {
        if (row.status !== "open") fail(409, "support_already_resolved");
        store.rate(`support:resolve:${actorId}`, 60);
        store.db.prepare("UPDATE support_requests SET status='resolved',resolution=?,resolved_at=? WHERE id=?").run(note, store.now(), id);
        return { id };
      });
      return { request: projection(store.db.prepare(`${selection} WHERE r.id=? AND r.matchmaker_id=?`).get(id, actorId)) };
    });
  }
}
