import { randomUUID } from "node:crypto";
import { INITIAL_PARIVAARS, FAMILY_BRANCHES, catalogueLabels, normalizeCatalogueName, safeCatalogueText, resolveParivaar } from "../src/catalogue.mjs";
import { fail, object, oneOf, requestKey } from "./validation.mjs";

const parse = value => JSON.parse(value);
const reserved = new Set(["unknown", "other", "अज्ञात", "अन्य"]);
function string(value, field, { max = 120, required = false, name = false } = {}) {
  if (value === undefined || value === null) value = "";
  const multiline = field === "context" || field === "note";
  if (typeof value !== "string" || value.length > max * 4) fail(400, "validation", [field]);
  const normalized = value.normalize("NFC").replace(/\r\n?/g, "\n");
  if (!safeCatalogueText(multiline ? normalized.replace(/\n/g, "") : normalized, max) || [...normalized].length > max)
    fail(400, "validation", [field]);
  const result = multiline ? normalized.trim() : normalized.trim().replace(/\s+/gu, " ");
  if ((required && !result) || (name && reserved.has(normalizeCatalogueName(result)))) fail(400, "validation", [field]);
  return result;
}
function pagination(query, review = false) {
  object(query, review ? ["limit", "offset", "status"] : ["limit", "offset"]);
  const integer = (value, fallback, min, max) => {
    if (value === undefined) return fallback;
    if (!["number", "string"].includes(typeof value) || !/^\d+$/.test(String(value))) fail(400, "validation", ["pagination"]);
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) fail(400, "validation", ["pagination"]);
    return parsed;
  };
  return { limit: integer(query.limit, 50, 1, 100), offset: integer(query.offset, 0, 0, 100000), ...(review ? { status: oneOf(query.status ?? "pending", ["pending", "approved", "rejected"], "status") } : {}) };
}
function projection(row, reviewer = false) {
  const data = parse(row.data);
  const result = { id: row.id, ...data, status: row.status, createdAt: new Date(row.created_at).toISOString() };
  if (row.decision) result.decision = parse(row.decision);
  if (reviewer) result.requester = { id: row.requester_id, name: row.requester_name };
  return result;
}

export function migrateCatalogue(store) {
  store.db.exec(`
    CREATE TABLE parivaar_entries (id TEXT PRIMARY KEY, name TEXT NOT NULL, name_hi TEXT NOT NULL, context TEXT NOT NULL, created_at INTEGER NOT NULL) STRICT;
    CREATE TABLE parivaar_labels (normalized TEXT PRIMARY KEY, entry_id TEXT NOT NULL REFERENCES parivaar_entries(id), label TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('canonical','alias'))) STRICT;
    CREATE INDEX parivaar_labels_by_entry ON parivaar_labels(entry_id);
    CREATE TABLE catalogue_reviewers (account_id TEXT PRIMARY KEY REFERENCES accounts(id), granted_at INTEGER NOT NULL) STRICT;
    CREATE TABLE catalogue_reviewer_audit (id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), action TEXT NOT NULL CHECK(action IN ('grant','revoke')), created_at INTEGER NOT NULL) STRICT;
    CREATE TABLE catalogue_submissions (id TEXT PRIMARY KEY, requester_id TEXT NOT NULL REFERENCES accounts(id), data TEXT NOT NULL CHECK(json_valid(data)), status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')), created_at INTEGER NOT NULL, decided_at INTEGER) STRICT;
    CREATE INDEX catalogue_submissions_by_requester ON catalogue_submissions(requester_id,created_at);
    CREATE INDEX catalogue_submissions_by_status ON catalogue_submissions(status,created_at);
    CREATE TABLE catalogue_decisions (submission_id TEXT PRIMARY KEY REFERENCES catalogue_submissions(id), reviewer_id TEXT NOT NULL REFERENCES accounts(id), action TEXT NOT NULL CHECK(action IN ('create','alias','reject')), entry_id TEXT REFERENCES parivaar_entries(id), data TEXT NOT NULL CHECK(json_valid(data)), created_at INTEGER NOT NULL) STRICT;
  `);
  for (const entry of INITIAL_PARIVAARS) {
    store.db.prepare("INSERT INTO parivaar_entries VALUES (?,?,?,?,?)").run(entry.id, entry.name, entry.nameHi, entry.context, store.now());
    for (const label of catalogueLabels(entry)) store.db.prepare("INSERT INTO parivaar_labels VALUES (?,?,?,'canonical')").run(normalizeCatalogueName(label), entry.id, label);
  }
  const catalogue = new CatalogueStore(store);
  for (const row of store.db.prepare("SELECT id,data FROM profiles").all()) {
    const profile = catalogue.profile(parse(row.data));
    store.db.prepare("UPDATE profiles SET data=? WHERE id=?").run(JSON.stringify(profile), row.id);
  }
  store.db.exec("PRAGMA user_version = 7;");
}

export class CatalogueStore {
  constructor(store) { this.store = store; }
  entries() {
    const labels = this.store.db.prepare("SELECT entry_id,label FROM parivaar_labels WHERE kind='alias' ORDER BY normalized").all();
    return this.store.db.prepare("SELECT id,name,name_hi AS nameHi,context FROM parivaar_entries ORDER BY created_at,rowid").all().map(row => ({ ...row, aliases: labels.filter(label => label.entry_id === row.id).map(label => label.label) }));
  }
  isReviewer(actorId) { return !!this.store.db.prepare("SELECT 1 FROM catalogue_reviewers WHERE account_id=?").get(actorId); }
  requireReviewer(actorId) { if (!this.isReviewer(actorId)) fail(403, "permission"); }
  setReviewer(actorId, enabled) {
    this.store.assertDev();
    if (typeof enabled !== "boolean") fail(400, "validation");
    return this.store.transaction(() => {
      this.store.account(actorId);
      if (this.isReviewer(actorId) === enabled) return { changed: false };
      if (enabled) this.store.db.prepare("INSERT INTO catalogue_reviewers VALUES (?,?)").run(actorId, this.store.now());
      else this.store.db.prepare("DELETE FROM catalogue_reviewers WHERE account_id=?").run(actorId);
      this.store.db.prepare("INSERT INTO catalogue_reviewer_audit VALUES (?,?,?,?)").run(randomUUID(), actorId, enabled ? "grant" : "revoke", this.store.now());
      return { changed: true };
    });
  }
  list(token, query = {}) {
    object(query, []);
    return this.store.transaction(() => {
      this.store.authenticate(token);
      return { items: this.entries() };
    }, { readOnly: true });
  }
  submissions(token, query = {}, review = false) {
    const { limit, offset, status } = pagination(query, review), store = this.store;
    return store.transaction(() => {
      const actorId = store.authenticate(token);
      if (review) this.requireReviewer(actorId);
      const condition = review ? "s.status=?" : "s.requester_id=?", parameter = review ? status : actorId;
      const total = store.db.prepare(`SELECT count(*) AS n FROM catalogue_submissions s WHERE ${condition}`).get(parameter).n;
      const rows = store.db.prepare(`SELECT s.*,d.data AS decision,a.name AS requester_name FROM catalogue_submissions s JOIN accounts a ON a.id=s.requester_id LEFT JOIN catalogue_decisions d ON d.submission_id=s.id WHERE ${condition} ORDER BY s.created_at DESC,s.rowid DESC LIMIT ? OFFSET ?`).all(parameter, limit, offset);
      return { items: rows.map(row => projection(row, review)), total, limit, offset };
    }, { readOnly: true });
  }
  submission(id) {
    return this.store.db.prepare("SELECT s.*,d.data AS decision,a.name AS requester_name FROM catalogue_submissions s JOIN accounts a ON a.id=s.requester_id LEFT JOIN catalogue_decisions d ON d.submission_id=s.id WHERE s.id=?").get(id);
  }
  submit(token, input, key) {
    object(input, ["name", "nameHi", "context", "note", "targetEntryId"]);
    const data = {
      name: string(input.name, "name", { required: true, name: true }),
      nameHi: string(input.nameHi, "nameHi", { name: true }),
      context: string(input.context, "context", { max: 500 }),
      note: string(input.note, "note", { max: 1000 }),
      targetEntryId: input.targetEntryId === undefined || input.targetEntryId === null ? null : string(input.targetEntryId, "targetEntryId", { required: true }),
    };
    key = requestKey(key);
    const store = this.store;
    return store.transaction(() => {
      const actorId = store.authenticate(token);
      const result = store.idempotent(actorId, key, "catalogueSubmit", data, () => {
        if (data.targetEntryId && !store.db.prepare("SELECT 1 FROM parivaar_entries WHERE id=?").get(data.targetEntryId)) fail(400, "validation", ["targetEntryId"]);
        for (const label of [data.name, data.nameHi].filter(Boolean)) {
          if (store.db.prepare("SELECT 1 FROM parivaar_labels WHERE normalized=?").get(normalizeCatalogueName(label))) fail(409, "catalogue_name_exists");
        }
        const pending = store.db.prepare("SELECT data FROM catalogue_submissions WHERE requester_id=? AND status='pending'").all(actorId).map(row => parse(row.data));
        if (pending.some(item => normalizeCatalogueName(item.name) === normalizeCatalogueName(data.name) && item.targetEntryId === data.targetEntryId)) fail(409, "catalogue_duplicate_submission");
        if (pending.length >= 20) fail(409, "catalogue_pending_limit");
        store.rate(`catalogue:submit:${actorId}`, 10);
        const id = randomUUID();
        store.db.prepare("INSERT INTO catalogue_submissions VALUES (?,?,?,'pending',?,NULL)").run(id, actorId, JSON.stringify(data), store.now());
        return { id };
      });
      return { submission: projection(this.submission(result.id)) };
    });
  }
  decide(token, id, input, key) {
    object(input, ["action", "entryId", "name", "nameHi", "context", "note"]);
    const action = oneOf(input.action, ["create", "alias", "reject"], "action");
    if (action === "create" && input.entryId !== undefined) fail(400, "validation", ["entryId"]);
    if (action !== "create" && ["name", "nameHi", "context"].some(field => input[field] !== undefined)) fail(400, "validation");
    if (action === "reject" && input.entryId !== undefined) fail(400, "validation", ["entryId"]);
    const decisionInput = { action, note: string(input.note, "note", { required: true, max: 1000 }) };
    if (action === "alias") decisionInput.entryId = string(input.entryId, "entryId", { required: true });
    if (action === "create") {
      for (const field of ["name", "nameHi", "context"]) if (input[field] !== undefined) decisionInput[field] = string(input[field], field, { name: field !== "context", required: field === "name", max: field === "context" ? 500 : 120 });
    }
    key = requestKey(key);
    const store = this.store;
    return store.transaction(() => {
      const actorId = store.authenticate(token);
      this.requireReviewer(actorId);
      const row = this.submission(id);
      if (!row) fail(404, "not_found");
      store.idempotent(actorId, key, "catalogueDecide", { id, ...decisionInput }, () => {
        if (row.status !== "pending") fail(409, "catalogue_already_reviewed");
        store.rate(`catalogue:decision:${actorId}`, 60);
        const submitted = parse(row.data), now = store.now();
        const decision = { action, entryId: null, note: decisionInput.note, reviewedAt: new Date(now).toISOString() };
        if (action !== "reject") {
          let entry;
          if (action === "create") {
            entry = { id: `parivaar-${randomUUID()}`, name: decisionInput.name ?? submitted.name, nameHi: decisionInput.nameHi ?? submitted.nameHi, context: decisionInput.context ?? submitted.context };
          } else {
            entry = this.entries().find(item => item.id === decisionInput.entryId);
            if (!entry) fail(400, "validation", ["entryId"]);
          }
          const labels = new Map();
          for (const label of [submitted.name, submitted.nameHi, entry.name, entry.nameHi].filter(Boolean)) labels.set(normalizeCatalogueName(label), label);
          for (const normalized of labels.keys()) {
            const existing = store.db.prepare("SELECT entry_id FROM parivaar_labels WHERE normalized=?").get(normalized);
            if (existing && existing.entry_id !== entry.id) fail(409, "catalogue_name_exists");
          }
          if (action === "create") store.db.prepare("INSERT INTO parivaar_entries VALUES (?,?,?,?,?)").run(entry.id, entry.name, entry.nameHi, entry.context, now);
          for (const [normalized, label] of labels) {
            const kind = [entry.name, entry.nameHi].some(value => normalizeCatalogueName(value) === normalized) ? "canonical" : "alias";
            store.db.prepare("INSERT INTO parivaar_labels VALUES (?,?,?,?) ON CONFLICT(normalized) DO NOTHING").run(normalized, entry.id, label, kind);
          }
          Object.assign(decision, { entryId: entry.id, name: entry.name, nameHi: entry.nameHi, context: entry.context });
        }
        store.db.prepare("INSERT INTO catalogue_decisions VALUES (?,?,?,?,?,?)").run(id, actorId, action, decision.entryId, JSON.stringify(decision), now);
        store.db.prepare("UPDATE catalogue_submissions SET status=?,decided_at=? WHERE id=?").run(action === "reject" ? "rejected" : "approved", now, id);
        return { id };
      });
      return { submission: projection(this.submission(id), true) };
    });
  }

  /** Explicit approved IDs win. Otherwise only exact, unambiguous labels resolve. */
  profile(data) {
    const entries = this.entries(), branches = { ...data.branches }, familyIds = {};
    for (const branch of FAMILY_BRANCHES) {
      const suppliedId = data.familyIds?.[branch];
      const entry = Object.hasOwn(data.familyIds ?? {}, branch)
        ? (suppliedId ? entries.find(item => item.id === suppliedId) : null)
        : resolveParivaar(entries, branches[branch] ?? (branch === "dada" ? data.family : ""));
      if (suppliedId && !entry) fail(400, "validation", [`familyIds.${branch}`]);
      familyIds[branch] = entry?.id ?? null;
      if (entry) branches[branch] = entry.name;
      else branches[branch] ??= branch === "dada" ? data.family ?? "Unknown" : "Unknown";
    }
    return { ...data, branches, family: branches.dada, familyIds };
  }
}
