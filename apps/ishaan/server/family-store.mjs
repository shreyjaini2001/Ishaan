import { randomUUID } from "node:crypto";
import { displaySearchAliases } from "../src/display.mjs";
import { fail, object, oneOf } from "./validation.mjs";
import { familyId, familyPagination, peopleQuery, personInput, relationshipInput, pathQuery, PARENT_RELATIONS } from "./family-validation.mjs";

export const FAMILY_LIMITS = Object.freeze({ maxSteps: 8, maxVisitedPeople: 200, maxExaminedLinks: 1000 });
const MAX_WORKSPACE_PEOPLE = 500;
const MAX_WORKSPACE_REPORTS = 2000;

export function migrateFamily(store) {
  store.db.exec(`
    CREATE TABLE family_people (
      id TEXT PRIMARY KEY,
      candidate_id TEXT UNIQUE REFERENCES profiles(id),
      origin_candidate_id TEXT NOT NULL REFERENCES profiles(id),
      name TEXT NOT NULL, city TEXT NOT NULL,
      life_status TEXT NOT NULL CHECK(life_status IN ('living','deceased','unknown')),
      contributor_id TEXT NOT NULL REFERENCES accounts(id),
      withdrawn INTEGER NOT NULL DEFAULT 0 CHECK(withdrawn IN (0,1)),
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      CHECK(candidate_id IS NULL OR (candidate_id=origin_candidate_id AND withdrawn=0 AND life_status='living'))
    ) STRICT;
    CREATE INDEX family_people_origin ON family_people(origin_candidate_id,withdrawn,id);
    CREATE TABLE family_relationships (
      id TEXT PRIMARY KEY,
      origin_candidate_id TEXT NOT NULL REFERENCES profiles(id),
      from_person_id TEXT NOT NULL REFERENCES family_people(id),
      to_person_id TEXT NOT NULL REFERENCES family_people(id),
      relation TEXT NOT NULL CHECK(relation IN ('mother','father','parent','sibling','spouse','friend','extended')),
      parent_kind TEXT NOT NULL CHECK(parent_kind IN ('unknown','biological','adoptive','step')),
      detail TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('reported','confirmed','disputed','withdrawn')),
      contributor_id TEXT NOT NULL REFERENCES accounts(id),
      duplicate_key TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      CHECK(from_person_id<>to_person_id),
      CHECK(relation IN ('mother','father','parent') OR parent_kind='unknown')
    ) STRICT;
    CREATE INDEX family_relationships_from ON family_relationships(from_person_id,status);
    CREATE INDEX family_relationships_to ON family_relationships(to_person_id,status);
    CREATE INDEX family_relationships_origin ON family_relationships(origin_candidate_id,id);
    CREATE UNIQUE INDEX family_relationships_unique_live ON family_relationships(origin_candidate_id,duplicate_key) WHERE status IN ('reported','confirmed');
    CREATE TABLE family_confirmations (
      relationship_id TEXT NOT NULL REFERENCES family_relationships(id),
      person_id TEXT NOT NULL REFERENCES family_people(id),
      actor_id TEXT NOT NULL REFERENCES accounts(id),
      created_at INTEGER NOT NULL,
      PRIMARY KEY(relationship_id,person_id)
    ) STRICT;
    CREATE TABLE family_history (
      id INTEGER PRIMARY KEY,
      entity_type TEXT NOT NULL CHECK(entity_type IN ('person','relationship')),
      entity_id TEXT NOT NULL,
      actor_id TEXT NOT NULL REFERENCES accounts(id),
      action TEXT NOT NULL,
      data TEXT NOT NULL CHECK(json_valid(data)),
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX family_history_entity ON family_history(entity_type,entity_id,id);
  `);
  for (const row of store.db.prepare("SELECT id,owner_id FROM profiles").all()) ensureCandidatePerson(store, row.id, row.owner_id);
  store.db.exec("PRAGMA user_version = 4;");
}

/** Profile text is projected dynamically. Names and prior forms never establish a second identity. */
export function ensureCandidatePerson(store, candidateId, actorId) {
  store.db.prepare(`INSERT OR IGNORE INTO family_people
    (id,candidate_id,origin_candidate_id,name,city,life_status,contributor_id,created_at,updated_at)
    VALUES (?,?,?,'','','living',?,?,?)`).run(randomUUID(), candidateId, candidateId, actorId, store.now(), store.now());
}

// Apply visibility in SQL before counting, pagination, context, or traversal. Every link also
// depends on its own originating workspace, which can differ from an endpoint's workspace.
const VISIBLE = `WITH visible_people AS (
  SELECT f.*,p.owner_id AS origin_owner_id,g.level AS origin_level,
    c.owner_id AS candidate_owner_id,
    CASE WHEN f.candidate_id IS NULL THEN f.name ELSE json_extract(c.data,'$.name') END AS display_name,
    CASE WHEN f.candidate_id IS NULL THEN f.city ELSE json_extract(c.data,'$.city') END AS display_city
  FROM family_people f JOIN profiles p ON p.id=f.origin_candidate_id
  LEFT JOIN profiles c ON c.id=f.candidate_id
  LEFT JOIN grants g ON g.candidate_id=p.id AND g.account_id=$actor AND g.status='approved'
  WHERE f.withdrawn=0 AND (p.status='active' OR p.owner_id=$actor OR g.level IS NOT NULL)
), visible_relationships AS (
  SELECT r.* FROM family_relationships r
  JOIN visible_people f ON f.id=r.from_person_id JOIN visible_people t ON t.id=r.to_person_id
  JOIN profiles p ON p.id=r.origin_candidate_id
  LEFT JOIN grants g ON g.candidate_id=p.id AND g.account_id=$actor AND g.status='approved'
  WHERE p.status='active' OR p.owner_id=$actor OR g.level IS NOT NULL
)`;

export class FamilyStore {
  constructor(store) { this.store = store; this.db = store.db; }
  read(token, fn) {
    return this.store.transaction(() => {
      const actorId = this.store.authenticate(token);
      this.store.requireMember(actorId);
      return fn(actorId);
    }, { readOnly: true });
  }
  write(token, fn) {
    return this.store.transaction(() => {
      const actorId = this.store.authenticate(token);
      this.store.requireMember(actorId);
      this.store.rate(`family:account:${actorId}`, 120);
      this.store.rate("family:all", 1000);
      return fn(actorId);
    });
  }
  all(sql, actorId, params = {}) { return this.db.prepare(`${VISIBLE} ${sql}`).all({ $actor: actorId, ...params }); }
  row(sql, actorId, params = {}) { return this.db.prepare(`${VISIBLE} ${sql}`).get({ $actor: actorId, ...params }); }
  personRow(actorId, id) {
    const person = this.row("SELECT * FROM visible_people WHERE id=$id", actorId, { $id: id });
    if (!person) fail(404, "not_found");
    return person;
  }
  relationRow(actorId, id) {
    const relationship = this.row("SELECT * FROM visible_relationships WHERE id=$id", actorId, { $id: id });
    if (!relationship) fail(404, "not_found");
    return relationship;
  }
  workspace(actorId, candidateId, write = false) {
    const profile = this.store.visibleProfile(actorId, candidateId);
    if (write && profile.owner_id !== actorId && profile.level !== "full") fail(403, "permission");
    return profile;
  }
  person(actorId, row) {
    const canEdit = !row.candidate_id && (row.origin_owner_id === actorId || row.origin_level === "full");
    return { id: row.id, candidateId: row.candidate_id, originCandidateId: row.origin_candidate_id,
      name: row.display_name, city: row.display_city, lifeStatus: row.life_status, canEdit, canWithdraw: canEdit };
  }
  relationship(actorId, row) {
    const from = this.personRow(actorId, row.from_person_id), to = this.personRow(actorId, row.to_person_id);
    const origin = this.workspace(actorId, row.origin_candidate_id);
    const confirmations = this.db.prepare("SELECT person_id FROM family_confirmations WHERE relationship_id=? ORDER BY person_id").all(row.id).map((item) => item.person_id);
    const ownEndpoint = [from, to].find((person) => person.candidate_owner_id === actorId);
    const live = ["reported", "confirmed"].includes(row.status);
    return {
      id: row.id, originCandidateId: row.origin_candidate_id, from: this.person(actorId, from), to: this.person(actorId, to),
      relation: row.relation, parentKind: row.parent_kind, detail: row.detail, status: row.status,
      contributor: { name: this.store.account(row.contributor_id).name }, createdAt: new Date(row.created_at).toISOString(), confirmations,
      permissions: {
        confirm: row.status === "reported" && !!from.candidate_id && !!to.candidate_id && !!ownEndpoint && !confirmations.includes(ownEndpoint.id),
        dispute: live && (origin.owner_id === actorId || !!ownEndpoint),
        withdraw: row.status !== "withdrawn" && (origin.owner_id === actorId || (row.contributor_id === actorId && origin.level === "full")),
      },
    };
  }
  history(type, id, actorId, action, data) {
    this.db.prepare("INSERT INTO family_history(entity_type,entity_id,actor_id,action,data,created_at) VALUES (?,?,?,?,?,?)")
      .run(type, id, actorId, action, JSON.stringify(data), this.store.now());
  }
  listPeople(token, query = {}) {
    const { q, candidateId, limit, offset } = peopleQuery(query);
    return this.read(token, (actorId) => {
      if (candidateId) this.workspace(actorId, candidateId);
      // instr avoids LIKE wildcard semantics. SQLite case folding covers ASCII; Hindi is literal.
      const where = "WHERE ($candidate='' OR origin_candidate_id=$candidate) AND ($q='' OR instr(lower(display_name),lower($q))>0 OR instr(lower(display_city),lower($q))>0 OR instr(lower(coalesce(candidate_id,'')),lower($q))>0 OR display_name IN (SELECT value FROM json_each($aliases)) OR display_city IN (SELECT value FROM json_each($aliases)))";
      const params = { $candidate: candidateId, $q: q, $aliases: JSON.stringify(displaySearchAliases(q)) };
      const total = this.row(`SELECT count(*) AS n FROM visible_people ${where}`, actorId, params).n;
      const rows = this.all(`SELECT * FROM visible_people ${where} ORDER BY display_name COLLATE NOCASE,id LIMIT $limit OFFSET $offset`, actorId, { ...params, $limit: limit, $offset: offset });
      const items = rows.map((row) => {
        const links = this.all("SELECT * FROM visible_relationships WHERE (from_person_id=$id OR to_person_id=$id) AND status IN ('reported','confirmed') AND relation<>'extended' ORDER BY created_at DESC,id LIMIT 3", actorId, { $id: row.id });
        const context = links.map((link) => {
          const forward = link.from_person_id === row.id;
          const other = this.personRow(actorId, forward ? link.to_person_id : link.from_person_id);
          return { personId: other.id, name: other.display_name, relation: link.relation, direction: forward ? "forward" : "reverse", status: link.status };
        });
        return { ...this.person(actorId, row), context };
      });
      return { items, total, limit, offset };
    });
  }
  getPerson(token, id, query = {}) {
    familyId(id, "id"); object(query, ["limit", "offset"]);
    const { limit, offset } = familyPagination(query);
    return this.read(token, (actorId) => {
      const person = this.person(actorId, this.personRow(actorId, id));
      const where = "WHERE from_person_id=$id OR to_person_id=$id";
      const total = this.row(`SELECT count(*) AS n FROM visible_relationships ${where}`, actorId, { $id: id }).n;
      const rows = this.all(`SELECT * FROM visible_relationships ${where} ORDER BY created_at DESC,id LIMIT $limit OFFSET $offset`, actorId, { $id: id, $limit: limit, $offset: offset });
      return { person, relationships: rows.map((row) => this.relationship(actorId, row)), total, limit, offset };
    });
  }
  createPerson(token, input, key) {
    const data = personInput(input);
    return this.write(token, (actorId) => {
      this.workspace(actorId, data.originCandidateId, true);
      const result = this.store.idempotent(actorId, key, "createFamilyPerson", data, () => {
        if (this.db.prepare("SELECT count(*) AS n FROM family_people WHERE origin_candidate_id=?").get(data.originCandidateId).n >= MAX_WORKSPACE_PEOPLE) fail(409, "family_workspace_limit");
        const id = randomUUID(), now = this.store.now();
        this.db.prepare(`INSERT INTO family_people(id,origin_candidate_id,name,city,life_status,contributor_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)`)
          .run(id, data.originCandidateId, data.name, data.city, data.lifeStatus, actorId, now, now);
        this.history("person", id, actorId, "create", data);
        return { id };
      });
      return { person: this.person(actorId, this.personRow(actorId, result.id)) };
    });
  }
  updatePerson(token, id, input) {
    familyId(id, "id"); const data = personInput(input, true);
    return this.write(token, (actorId) => {
      const row = this.personRow(actorId, id);
      this.workspace(actorId, row.origin_candidate_id, true);
      if (row.candidate_id) fail(403, "candidate_profile_required");
      if (data.action === "withdraw") {
        this.db.prepare("UPDATE family_people SET withdrawn=1,updated_at=? WHERE id=?").run(this.store.now(), id);
        this.history("person", id, actorId, "withdraw", {});
        return { ok: true };
      }
      const next = { name: data.name ?? row.name, city: data.city ?? row.city, lifeStatus: data.lifeStatus ?? row.life_status };
      this.db.prepare("UPDATE family_people SET name=?,city=?,life_status=?,updated_at=? WHERE id=?").run(next.name, next.city, next.lifeStatus, this.store.now(), id);
      this.history("person", id, actorId, "edit", { previous: { name: row.name, city: row.city, lifeStatus: row.life_status }, next });
      return { person: this.person(actorId, this.personRow(actorId, id)) };
    });
  }
  checkAncestry(actorId, childId, parentId) {
    // A precise cycle explanation is safe only when the actor can already inspect every
    // relevant person, originating workspace, and parent report. Bound this check too.
    const visible = this.db.prepare(`${VISIBLE.replace(/^WITH/, "WITH RECURSIVE")}, ancestors(id) AS (
      SELECT $parent UNION
      SELECT r.to_person_id FROM visible_relationships r JOIN ancestors a ON a.id=r.from_person_id
      WHERE r.relation IN ('mother','father','parent') AND r.status IN ('reported','confirmed')
      LIMIT 1001
    ) SELECT id FROM ancestors`).all({ $actor: actorId, $parent: parentId });
    if (visible.some((row) => row.id === childId)) fail(400, "family_cycle");
    // Enforce global consistency without identifying a hidden route, its size, or why the
    // report cannot be accepted. Spouse and sibling links cannot create inferred ancestry.
    const rows = this.db.prepare(`WITH RECURSIVE ancestors(id) AS (
      SELECT ? UNION
      SELECT r.to_person_id FROM family_relationships r JOIN ancestors a ON a.id=r.from_person_id
      JOIN family_people f ON f.id=r.from_person_id AND f.withdrawn=0
      JOIN family_people t ON t.id=r.to_person_id AND t.withdrawn=0
      WHERE r.relation IN ('mother','father','parent') AND r.status IN ('reported','confirmed')
      LIMIT 1001
    ) SELECT id FROM ancestors`).all(parentId);
    if (rows.some((row) => row.id === childId) || rows.length > 1000 || visible.length > 1000) fail(409, "family_relationship_conflict");
  }
  createRelationship(token, input, key) {
    const data = relationshipInput(input);
    if (data.fromPersonId === data.toPersonId) fail(400, "same_person");
    return this.write(token, (actorId) => {
      this.workspace(actorId, data.originCandidateId, true);
      const from = this.personRow(actorId, data.fromPersonId), to = this.personRow(actorId, data.toPersonId);
      if (![from, to].some((person) => person.origin_candidate_id === data.originCandidateId)) fail(403, "family_workspace_endpoint_required");
      const result = this.store.idempotent(actorId, key, "createFamilyRelationship", data, () => {
        if (this.db.prepare("SELECT count(*) AS n FROM family_relationships WHERE origin_candidate_id=?").get(data.originCandidateId).n >= MAX_WORKSPACE_REPORTS) fail(409, "family_workspace_limit");
        const endpoints = [data.fromPersonId, data.toPersonId];
        if (["spouse", "sibling", "friend"].includes(data.relation)) endpoints.sort();
        const duplicateKey = JSON.stringify([...endpoints, data.relation, data.parentKind, data.relation === "extended" ? data.detail : ""]);
        if (this.db.prepare("SELECT 1 FROM family_relationships WHERE origin_candidate_id=? AND duplicate_key=? AND status IN ('reported','confirmed')").get(data.originCandidateId, duplicateKey)) fail(409, "family_relationship_exists");
        if (PARENT_RELATIONS.includes(data.relation)) this.checkAncestry(actorId, data.fromPersonId, data.toPersonId);
        const id = randomUUID();
        this.db.prepare(`INSERT INTO family_relationships(id,origin_candidate_id,from_person_id,to_person_id,relation,parent_kind,detail,status,contributor_id,duplicate_key,created_at) VALUES (?,?,?,?,?,?,?,'reported',?,?,?)`)
          .run(id, data.originCandidateId, data.fromPersonId, data.toPersonId, data.relation, data.parentKind, data.detail, actorId, duplicateKey, this.store.now());
        this.history("relationship", id, actorId, "report", data);
        return { id };
      });
      return { relationship: this.relationship(actorId, this.relationRow(actorId, result.id)) };
    });
  }
  decideRelationship(token, id, input) {
    familyId(id, "id"); object(input, ["action"]);
    const action = oneOf(input.action, ["confirm", "dispute", "withdraw"], "action");
    return this.write(token, (actorId) => {
      if (action === "withdraw") {
        // A contributor must be able to retract a known report after an endpoint becomes
        // private. Select its raw row only through current origin-workspace authority.
        const row = this.db.prepare(`SELECT r.* FROM family_relationships r
          JOIN profiles p ON p.id=r.origin_candidate_id
          LEFT JOIN grants g ON g.candidate_id=p.id AND g.account_id=? AND g.status='approved'
          WHERE r.id=? AND (p.owner_id=? OR (r.contributor_id=? AND g.level='full'))`)
          .get(actorId, id, actorId, actorId);
        if (!row) {
          const visible = this.row("SELECT id FROM visible_relationships WHERE id=$id", actorId, { $id: id });
          fail(visible ? 403 : 404, visible ? "permission" : "not_found");
        }
        if (row.status !== "withdrawn") {
          this.db.prepare("UPDATE family_relationships SET status='withdrawn' WHERE id=?").run(id);
          this.history("relationship", id, actorId, "withdraw", {});
        }
        const visible = this.row("SELECT * FROM visible_relationships WHERE id=$id", actorId, { $id: id });
        return visible ? { relationship: this.relationship(actorId, visible) } : { ok: true };
      }
      const row = this.relationRow(actorId, id), projection = this.relationship(actorId, row);
      const ownEndpoint = [row.from_person_id, row.to_person_id].map((personId) => this.personRow(actorId, personId)).find((person) => person.candidate_owner_id === actorId);
      const origin = this.workspace(actorId, row.origin_candidate_id);
      const authority = action === "confirm" ? !!ownEndpoint : !!ownEndpoint || origin.owner_id === actorId;
      if (!authority) fail(403, "permission");
      if (action === "confirm" && (!projection.from.candidateId || !projection.to.candidateId)) fail(409, "candidate_endpoints_required");
      const targetStatus = action === "dispute" ? "disputed" : "confirmed";
      if (["disputed", "withdrawn"].includes(row.status)) {
        if (row.status === targetStatus) return { relationship: projection };
        fail(409, "relationship_terminal");
      }
      if (action === "confirm") {
        if (projection.confirmations.includes(ownEndpoint.id)) return { relationship: projection };
        this.db.prepare("INSERT INTO family_confirmations(relationship_id,person_id,actor_id,created_at) VALUES (?,?,?,?)").run(id, ownEndpoint.id, actorId, this.store.now());
        if (projection.confirmations.length === 1) this.db.prepare("UPDATE family_relationships SET status='confirmed' WHERE id=?").run(id);
      } else this.db.prepare("UPDATE family_relationships SET status=? WHERE id=?").run(targetStatus, id);
      this.history("relationship", id, actorId, action, action === "confirm" ? { personId: ownEndpoint.id } : {});
      return { relationship: this.relationship(actorId, this.relationRow(actorId, id)) };
    });
  }
  findPath(token, query) {
    const data = pathQuery(query);
    return this.read(token, (actorId) => {
      this.personRow(actorId, data.from); this.personRow(actorId, data.to);
      const visited = new Map([[data.from, { depth: 0, previous: null, link: null }]]), queue = [data.from];
      let examinedLinks = 0, limited = false, found = data.from === data.to;
      for (let cursor = 0; cursor < queue.length && !found; cursor++) {
        const current = queue[cursor], depth = visited.get(current).depth;
        const allowance = FAMILY_LIMITS.maxExaminedLinks - examinedLinks;
        if (allowance <= 0) { limited = true; break; }
        const links = this.all(`SELECT * FROM visible_relationships
          WHERE (from_person_id=$id OR to_person_id=$id)
          AND (status='confirmed' OR ($reported=1 AND status='reported'))
          AND relation<>'extended' AND ($social=1 OR relation<>'friend')
          ORDER BY id LIMIT $limit`, actorId, { $id: current, $reported: Number(data.includeReported), $social: Number(data.includeSocial), $limit: allowance + 1 });
        if (links.length > allowance) limited = true;
        for (const link of links.slice(0, allowance)) {
          examinedLinks++;
          const next = link.from_person_id === current ? link.to_person_id : link.from_person_id;
          if (visited.has(next)) continue;
          if (depth >= FAMILY_LIMITS.maxSteps || visited.size >= FAMILY_LIMITS.maxVisitedPeople) { limited = true; continue; }
          visited.set(next, { depth: depth + 1, previous: current, link }); queue.push(next);
          if (next === data.to) { found = true; break; }
        }
      }
      const limits = { ...FAMILY_LIMITS, visitedPeople: visited.size, examinedLinks };
      if (!found) return { status: limited ? "limit" : "not_found", people: [], steps: [], limits };
      const ids = [], steps = [];
      for (let current = data.to; current !== null;) {
        ids.unshift(current);
        const { previous, link } = visited.get(current);
        if (link) steps.unshift({ relationshipId: link.id, from: previous, to: current, relation: link.relation,
          direction: link.from_person_id === previous ? "forward" : "reverse", parentKind: link.parent_kind,
          detail: link.detail, status: link.status, kind: link.relation === "friend" ? "social" : "family" });
        current = previous;
      }
      return { status: "found", people: ids.map((id) => this.person(actorId, this.personRow(actorId, id))), steps, limits };
    });
  }
}
