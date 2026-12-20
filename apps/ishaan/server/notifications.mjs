import { fail, object } from "./validation.mjs";

export function migrateNotifications(store) {
  store.db.exec(`
    CREATE TABLE notification_reads (
      account_id TEXT NOT NULL,
      ping_id TEXT NOT NULL,
      event_id TEXT NOT NULL CHECK(length(event_id) BETWEEN 1 AND 160),
      read_at INTEGER NOT NULL,
      PRIMARY KEY(account_id,event_id),
      FOREIGN KEY(ping_id,account_id) REFERENCES ping_audience(ping_id,account_id) ON DELETE CASCADE
    ) STRICT;
    PRAGMA user_version = 5;
  `);
}

// The immutable ping audience is the same historical authorization boundary as the
// inbox. Joining it BEFORE aggregation/pagination prevents counts leaking activity.
const EVENTS = `WITH visible_pings AS (
  SELECT p.*,r.data AS response_data,t.owner_id AS target_owner_id
  FROM ping_audience a JOIN pings p ON p.id=a.ping_id
  JOIN profiles t ON t.id=p.to_candidate_id
  LEFT JOIN ping_responses r ON r.ping_id=p.id
  WHERE a.account_id=?
), events AS (
  SELECT 'interest:'||id AS event_id,'interest' AS type,id AS ping_id,
    data AS ping_data,NULL AS response_data,NULL AS message_data,target_owner_id,
    json_extract(data,'$.createdAt') AS created_at
  FROM visible_pings WHERE sender_id<>?
  UNION ALL
  SELECT 'response:'||id||':'||COALESCE(json_extract(response_data,'$.notificationVersion'),0),
    'response',id,data,response_data,NULL,target_owner_id,json_extract(response_data,'$.createdAt')
  FROM visible_pings WHERE response_data IS NOT NULL AND json_extract(response_data,'$.actorId')<>?
  UNION ALL
  SELECT 'message:'||m.id,'message',p.id,p.data,NULL,m.data,p.target_owner_id,json_extract(m.data,'$.createdAt')
  FROM visible_pings p JOIN ping_replies m ON m.ping_id=p.id WHERE m.sender_id<>?
), visible_events AS (
  SELECT e.*,CASE WHEN r.event_id IS NULL THEN 0 ELSE 1 END AS is_read
  FROM events e LEFT JOIN notification_reads r ON r.event_id=e.event_id AND r.account_id=?
)`;

function pagination(query) {
  object(query, ["limit", "offset"]);
  const integer = (value, fallback, minimum, maximum) => {
    if (value === undefined) return fallback;
    if ((typeof value !== "number" && typeof value !== "string") || !/^\d+$/.test(String(value))) fail(400, "validation", ["pagination"]);
    const result = Number(value);
    if (!Number.isSafeInteger(result) || result < minimum || result > maximum) fail(400, "validation", ["pagination"]);
    return result;
  };
  return { limit: integer(query.limit, 50, 1, 100), offset: integer(query.offset, 0, 0, 100000) };
}

/** Preserve the role at the original exchange, never a newly edited grant. */
export function responseActor(ping, response, targetOwnerId) {
  if (response.actorId === ping.recipientId) return {
    actorName: ping.recipientName,
    actorRelation: ping.recipientRelation,
    actorRelationDetails: ping.recipientRelationDetails ?? "",
    actorCandidateName: ping.toCandidateName,
  };
  if (response.actorId === targetOwnerId) return {
    actorName: ping.toCandidateName, actorRelation: "self", actorRelationDetails: "", actorCandidateName: ping.toCandidateName,
  };
  // Old records lacking a provable participant role must not acquire a guessed one.
  return { actorName: "", actorRelation: "", actorRelationDetails: "", actorCandidateName: ping.toCandidateName };
}

function project(row) {
  const ping = JSON.parse(row.ping_data), response = row.response_data ? JSON.parse(row.response_data) : null;
  const message = row.message_data ? JSON.parse(row.message_data) : null;
  const attribution = message ? {
    actorName: message.senderName, actorRelation: message.relation,
    actorRelationDetails: message.relationDetails ?? "", actorCandidateName: message.fromCandidateName,
  } : response ? responseActor(ping, response, row.target_owner_id) : {
    actorName: ping.senderName, actorRelation: ping.relation,
    actorRelationDetails: ping.relationDetails ?? "", actorCandidateName: ping.fromCandidateName,
  };
  return {
    id: row.event_id, type: row.type, pingId: row.ping_id,
    fromCandidateId: ping.fromCandidateId, toCandidateId: ping.toCandidateId,
    fromCandidateName: ping.fromCandidateName, toCandidateName: ping.toCandidateName,
    ...attribution, ...(response ? { response: response.response } : {}),
    createdAt: row.created_at, read: !!row.is_read,
  };
}

export class NotificationStore {
  constructor(store) { this.store = store; }

  list(token, query = {}) {
    const { limit, offset } = pagination(query), store = this.store;
    return store.transaction(() => {
      const actorId = store.authenticate(token), bindings = [actorId, actorId, actorId, actorId, actorId];
      const counts = store.db.prepare(`${EVENTS} SELECT count(*) AS total,COALESCE(sum(1-is_read),0) AS unreadCount FROM visible_events`).get(...bindings);
      const rows = store.db.prepare(`${EVENTS} SELECT * FROM visible_events ORDER BY created_at DESC,event_id LIMIT ? OFFSET ?`).all(...bindings, limit, offset);
      return { items: rows.map(project), total: counts.total, unreadCount: counts.unreadCount, limit, offset };
    }, { readOnly: true });
  }

  markRead(token, id, input) {
    object(input, []);
    if (typeof id !== "string" || id.length > 160 || !/^(interest:[A-Za-z0-9_-]+|response:[A-Za-z0-9_-]+:\d+|message:[A-Za-z0-9_-]+)$/.test(id)) fail(404, "not_found");
    const store = this.store;
    return store.transaction(() => {
      const actorId = store.authenticate(token), bindings = [actorId, actorId, actorId, actorId, actorId];
      const event = store.db.prepare(`${EVENTS} SELECT ping_id FROM visible_events WHERE event_id=?`).get(...bindings, id);
      if (!event) fail(404, "not_found");
      store.db.prepare("INSERT INTO notification_reads(account_id,ping_id,event_id,read_at) VALUES (?,?,?,?) ON CONFLICT(account_id,event_id) DO NOTHING").run(actorId, event.ping_id, id, store.now());
      return { ok: true };
    });
  }
}
