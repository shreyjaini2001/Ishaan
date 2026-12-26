import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createInitialState, can, owner, relationFor, recipients, audience, sendPing, respond, searchProfiles, pairKey } from "../src/domain.mjs";
import { ApiError, fail, object, text, oneOf, normalizePhone, requestKey, profileInput, searchInput, pagination, MANAGER_RELATIONS, LEVELS } from "./validation.mjs";
import { FamilyStore, migrateFamily, ensureCandidatePerson } from "./family-store.mjs";
import { NotificationStore, migrateNotifications } from "./notifications.mjs";
import { RepliesStore, migrateReplies } from "./replies-store.mjs";
import { CatalogueStore, migrateCatalogue } from "./catalogue-store.mjs";
import { StaffStore, migrateStaff } from "./staff-store.mjs";
import { catalogueLabels, normalizeCatalogueName, resolveParivaar } from "../src/catalogue.mjs";
import { safeProfileExtras } from "../src/profile-extras.mjs";
import { safeProfileDetails } from "../src/profile-details.mjs";
import { mediaMetadata } from "./profile-media.mjs";
import { normalizePhotoCaption } from "../src/gallery.mjs";
import { BiodataDocuments, migrateBiodataDocuments } from "./biodata-documents.mjs";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const parse = (value) => JSON.parse(value);
const SESSION_MS = 24 * 60 * 60 * 1000;
const OTP_MS = 5 * 60 * 1000;
const RATE_MS = 15 * 60 * 1000;
const MAX_PROFILE_PHOTOS = 5;
export const SCHEMA_VERSION = 10;
export const DEMO_MEMBERS = ["aarav", "ananya", "kavya", "rhea", "nisha", "dev", "mihir", "suresh", "rekha", "neeta"].map((id, i) => ({ id, phone: `+199955501${String(i + 1).padStart(2, "0")}` }));

/** Durable development service. Never expose this development authentication adapter publicly. */
export class IshaanStore {
  constructor({ dbPath = ":memory:", allowDevAuth = false, seed = false, now = () => Date.now() } = {}) {
    this.now = now;
    this.allowDevAuth = allowDevAuth;
    if (allowDevAuth && process.env.NODE_ENV === "production") throw new Error("Development authentication is forbidden in production.");
    if (dbPath !== ":memory:") mkdirSync(dirname(resolve(dbPath)), { recursive: true });
    this.db = new DatabaseSync(dbPath, { timeout: 5000, enableForeignKeyConstraints: true, allowExtension: false });
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
    this.migrate();
    this.catalogue = new CatalogueStore(this);
    this.staff = new StaffStore(this);
    if (seed) this.seed();
    this.family = new FamilyStore(this);
    this.notifications = new NotificationStore(this);
    this.replies = new RepliesStore(this);
    this.biodata = new BiodataDocuments(this);
  }

  migrate() {
    // Read the version while holding the migration lock so two starters cannot race a DDL step.
    this.transaction(() => {
      const version = this.db.prepare("PRAGMA user_version").get().user_version;
      if (version > SCHEMA_VERSION) throw new Error("Database schema is newer than this server.");
      if (version === 0) this.db.exec(`
      CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, verified_at INTEGER NOT NULL, verification_mode TEXT NOT NULL CHECK(verification_mode = 'development'), candidate_id TEXT UNIQUE REFERENCES profiles(id)) STRICT;
      CREATE TABLE profiles (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL UNIQUE REFERENCES accounts(id), status TEXT NOT NULL CHECK(status IN ('active','paused','closed')), data TEXT NOT NULL CHECK(json_valid(data)), updated_at INTEGER NOT NULL) STRICT;
      CREATE TABLE grants (id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), candidate_id TEXT NOT NULL REFERENCES profiles(id), relation TEXT NOT NULL, relation_details TEXT NOT NULL DEFAULT '', level TEXT NOT NULL CHECK(level IN ('reader','restricted','full')), status TEXT NOT NULL CHECK(status IN ('pending','approved','declined','revoked')), UNIQUE(account_id,candidate_id)) STRICT;
      CREATE TABLE otp_challenges (id TEXT PRIMARY KEY, phone TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, consumed INTEGER NOT NULL DEFAULT 0 CHECK(consumed IN (0,1))) STRICT;
      CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), expires_at INTEGER NOT NULL) STRICT;
      CREATE TABLE rate_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL) STRICT;
      CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL) STRICT;
      INSERT INTO counters(name,value) VALUES ('candidate',1000);
      CREATE TABLE pings (id TEXT PRIMARY KEY, sender_id TEXT NOT NULL REFERENCES accounts(id), recipient_id TEXT NOT NULL REFERENCES accounts(id), from_candidate_id TEXT NOT NULL REFERENCES profiles(id), to_candidate_id TEXT NOT NULL REFERENCES profiles(id), data TEXT NOT NULL CHECK(json_valid(data)), created_at INTEGER NOT NULL, CHECK(from_candidate_id != to_candidate_id)) STRICT;
      CREATE INDEX pings_pair_side ON pings(from_candidate_id,to_candidate_id);
      CREATE TABLE ping_audience (ping_id TEXT NOT NULL REFERENCES pings(id), account_id TEXT NOT NULL REFERENCES accounts(id), PRIMARY KEY(ping_id,account_id)) STRICT;
      CREATE INDEX audience_by_account ON ping_audience(account_id,ping_id);
      CREATE TABLE ping_responses (ping_id TEXT PRIMARY KEY REFERENCES pings(id), data TEXT NOT NULL CHECK(json_valid(data))) STRICT;
      CREATE TABLE pair_blocks (pair_key TEXT PRIMARY KEY) STRICT;
      CREATE TABLE pair_quotas (from_candidate_id TEXT NOT NULL REFERENCES profiles(id), to_candidate_id TEXT NOT NULL REFERENCES profiles(id), used INTEGER NOT NULL CHECK(used BETWEEN 1 AND 3), PRIMARY KEY(from_candidate_id,to_candidate_id)) STRICT;
      CREATE TABLE idempotency (actor_id TEXT NOT NULL REFERENCES accounts(id), request_key TEXT NOT NULL, operation TEXT NOT NULL, fingerprint TEXT NOT NULL, response TEXT NOT NULL CHECK(json_valid(response)), PRIMARY KEY(actor_id,request_key)) STRICT;
      PRAGMA user_version = 1;
      `);
      if (version < 2) this.db.exec(`
        CREATE TABLE saved_profiles (
          account_id TEXT NOT NULL REFERENCES accounts(id),
          candidate_id TEXT NOT NULL REFERENCES profiles(id),
          created_at INTEGER NOT NULL,
          PRIMARY KEY(account_id,candidate_id)
        ) STRICT;
        PRAGMA user_version = 2;
      `);
      if (version < 3) this.db.exec(`
        CREATE TABLE profile_media (
          id TEXT PRIMARY KEY,
          candidate_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK(kind IN ('photo','biodata')),
          position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 4),
          mime_type TEXT NOT NULL,
          content BLOB NOT NULL,
          fingerprint TEXT NOT NULL,
          uploaded_at INTEGER NOT NULL,
          CHECK(
            (kind='photo' AND mime_type='image/jpeg' AND length(content) BETWEEN 1 AND 2097152) OR
            (kind='biodata' AND mime_type='application/pdf' AND position=0 AND length(content) BETWEEN 1 AND 5242880)
          ),
          UNIQUE(candidate_id,kind,fingerprint)
        ) STRICT;
        CREATE INDEX profile_media_by_position ON profile_media(candidate_id,kind,position);
        CREATE UNIQUE INDEX one_biodata_per_profile ON profile_media(candidate_id) WHERE kind='biodata';
        PRAGMA user_version = 3;
      `);
      if (version < 4) migrateFamily(this);
      if (version < 5) migrateNotifications(this);
      if (version < 6) migrateReplies(this);
      if (version < 7) migrateCatalogue(this);
      if (version < 8) migrateStaff(this);
      if (version < 9) this.db.exec(`
        CREATE TABLE profile_media_v9 (
          id TEXT PRIMARY KEY,
          candidate_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK(kind IN ('photo','biodata')),
          position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 4),
          mime_type TEXT NOT NULL,
          content BLOB NOT NULL,
          fingerprint TEXT NOT NULL,
          uploaded_at INTEGER NOT NULL,
          category TEXT,
          caption TEXT NOT NULL DEFAULT '' CHECK(length(caption)<=160),
          CHECK(
            (kind='photo' AND mime_type='image/jpeg' AND length(content) BETWEEN 1 AND 2097152 AND category IN ('personal','family') AND category IS NOT NULL) OR
            (kind='biodata' AND mime_type='application/pdf' AND position=0 AND length(content) BETWEEN 1 AND 5242880 AND category IS NULL AND caption='')
          ),
          UNIQUE(candidate_id,kind,fingerprint)
        ) STRICT;
        INSERT INTO profile_media_v9(id,candidate_id,kind,position,mime_type,content,fingerprint,uploaded_at,category,caption)
          SELECT id,candidate_id,kind,position,mime_type,content,fingerprint,uploaded_at,CASE WHEN kind='photo' THEN 'personal' ELSE NULL END,'' FROM profile_media;
        DROP TABLE profile_media;
        ALTER TABLE profile_media_v9 RENAME TO profile_media;
        CREATE INDEX profile_media_by_position ON profile_media(candidate_id,kind,category,position);
        CREATE UNIQUE INDEX one_biodata_per_profile ON profile_media(candidate_id) WHERE kind='biodata';
        PRAGMA user_version = 9;
      `);
      if (version < 10) migrateBiodataDocuments(this);
    });
  }

  close() { this.db.close(); }
  transaction(fn, { readOnly = false } = {}) {
    this.db.exec(readOnly ? "BEGIN" : "BEGIN IMMEDIATE");
    try { const result = fn(); this.db.exec("COMMIT"); return result; }
    catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
  seed() {
    this.transaction(() => {
      if (this.db.prepare("SELECT count(*) AS n FROM accounts").get().n) return;
      const state = createInitialState();
      for (const { id, phone } of DEMO_MEMBERS) {
        const account = state.accounts.find((a) => a.id === id);
        this.db.prepare("INSERT INTO accounts(id,name,phone,verified_at,verification_mode) VALUES (?,?,?,?,?)").run(id, account.name, phone, this.now(), "development");
      }
      for (const profile of state.profiles) {
        const account = state.accounts.find((a) => a.candidateId === profile.id);
        // Published fictional contacts are deliberately separate from sign-in numbers.
        const contacts = profile.contacts.map(({ accountId, ...contact }, i) => ({ ...contact, whatsapp: false, preferred: i === 0 }));
        const data = this.catalogue.profile({ ...profile, contacts, demoOnly: true });
        this.db.prepare("INSERT INTO profiles VALUES (?,?,?,?,?)").run(profile.id, account.id, profile.status, JSON.stringify(data), this.now());
        this.db.prepare("UPDATE accounts SET candidate_id=? WHERE id=?").run(profile.id, account.id);
        ensureCandidatePerson(this, profile.id, account.id);
      }
      for (const g of state.grants) this.db.prepare("INSERT INTO grants(id,account_id,candidate_id,relation,level,status) VALUES (?,?,?,?,?,?)").run(g.id, g.accountId, g.candidateId, g.relation, g.level, g.status);
      this.db.prepare("UPDATE counters SET value=1007 WHERE name='candidate'").run();
    });
  }

  assertDev() { if (!this.allowDevAuth || process.env.NODE_ENV === "production") fail(404, "not_found"); }
  rate(key, maximum) {
    const now = this.now();
    const row = this.db.prepare("SELECT * FROM rate_limits WHERE key=?").get(key);
    if (row && row.window_start + RATE_MS > now && row.count >= maximum) fail(429, "rate_limited");
    if (!row || row.window_start + RATE_MS <= now) this.db.prepare("INSERT INTO rate_limits VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET window_start=excluded.window_start,count=1").run(key, now);
    else this.db.prepare("UPDATE rate_limits SET count=count+1 WHERE key=?").run(key);
  }
  rateMediaUpload(actorId) {
    this.transaction(() => {
      this.rate("media:all", 120);
      this.rate(`media:account:${actorId}`, 30);
    });
  }
  requestOtp(input, ip = "local") {
    this.assertDev();
    object(input, ["phone"]);
    const phone = normalizePhone(input.phone);
    return this.transaction(() => {
      this.rate(`otp:phone:${digest(phone)}`, 5);
      this.rate(`otp:ip:${ip}`, 30);
      const id = randomUUID(), code = String(randomInt(100000, 1000000)), expiresAt = this.now() + OTP_MS;
      this.db.prepare("DELETE FROM otp_challenges WHERE expires_at < ?").run(this.now() - RATE_MS);
      this.db.prepare("UPDATE otp_challenges SET consumed=1 WHERE phone=?").run(phone);
      this.db.prepare("INSERT INTO otp_challenges(id,phone,code_hash,expires_at) VALUES (?,?,?,?)").run(id, phone, digest(`${id}:${code}`), expiresAt);
      return { challengeId: id, devCode: code, expiresAt, verificationMode: "development", delivery: "returned-locally-no-sms" };
    });
  }
  verifyOtp(input, ip = "local") {
    this.assertDev();
    object(input, ["challengeId", "code", "name"]);
    const challengeId = text(input.challengeId, "challengeId", { required: true, max: 80 });
    const code = text(input.code, "code", { required: true, max: 12 });
    const name = text(input.name, "name", { required: true });
    // Commit failed attempts/rate counters too; throwing within a transaction would undo them.
    const result = this.transaction(() => {
      this.rate(`verify:ip:${ip}`, 60);
      const challenge = this.db.prepare("SELECT * FROM otp_challenges WHERE id=?").get(challengeId);
      if (!challenge || challenge.consumed || challenge.expires_at <= this.now() || challenge.attempts >= 5) return { error: "invalid_or_expired_code" };
      this.db.prepare("UPDATE otp_challenges SET attempts=attempts+1 WHERE id=?").run(challengeId);
      const expected = Buffer.from(challenge.code_hash, "hex"), actual = Buffer.from(digest(`${challengeId}:${code}`), "hex");
      if (!timingSafeEqual(expected, actual)) return { error: "invalid_or_expired_code" };
      this.db.prepare("UPDATE otp_challenges SET consumed=1 WHERE id=?").run(challengeId);
      let account = this.db.prepare("SELECT * FROM accounts WHERE phone=?").get(challenge.phone);
      if (!account) {
        const id = randomUUID();
        this.db.prepare("INSERT INTO accounts(id,name,phone,verified_at,verification_mode) VALUES (?,?,?,?,?)").run(id, name, challenge.phone, this.now(), "development");
        account = this.db.prepare("SELECT * FROM accounts WHERE id=?").get(id);
      }
      const token = randomBytes(32).toString("hex"), expiresAt = this.now() + SESSION_MS;
      this.db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(this.now());
      this.db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(digest(token), account.id, expiresAt);
      return { token, expiresAt, account: this.accountProjection(account) };
    });
    if (result.error) fail(401, result.error);
    return result;
  }
  authenticate(token) {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) fail(401, "authentication_required");
    const row = this.db.prepare("SELECT a.* FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires_at>?").get(digest(token), this.now());
    if (!row) fail(401, "authentication_required");
    return row.id;
  }
  logout(token) { this.db.prepare("DELETE FROM sessions WHERE token_hash=?").run(digest(token)); return { ok: true }; }
  accountProjection(row) { return { id: row.id, name: row.name, candidateId: row.candidate_id ?? null, phoneVerified: true, verificationMode: "development" }; }
  account(actorId) {
    const row = this.db.prepare("SELECT * FROM accounts WHERE id=?").get(actorId);
    if (!row) fail(401, "authentication_required");
    return row;
  }
  state(actorId, candidateId) {
    // Internal only. Never serialize this state through HTTP.
    return {
      activeAccountId: actorId, representedCandidateId: candidateId,
      accounts: this.db.prepare("SELECT id,name,candidate_id AS candidateId FROM accounts").all(),
      profiles: this.db.prepare("SELECT data FROM profiles").all().map((row) => parse(row.data)),
      grants: this.db.prepare("SELECT id,account_id AS accountId,candidate_id AS candidateId,relation,relation_details AS relationDetails,level,status FROM grants").all(),
      pings: this.db.prepare("SELECT data FROM pings").all().map((row) => parse(row.data)),
      blockedPairs: this.db.prepare("SELECT pair_key FROM pair_blocks").all().map((row) => row.pair_key),
      responses: [],
    };
  }
  isMember(actorId) {
    const account = this.account(actorId);
    return !!account.candidate_id || !!this.db.prepare("SELECT 1 AS ok FROM grants WHERE account_id=? AND status='approved'").get(actorId);
  }
  requireMember(actorId) { if (!this.isMember(actorId)) fail(403, "candidate_or_approved_link_required"); }
  me(actorId) {
    const account = this.account(actorId);
    const state = this.state(actorId);
    const represented = state.profiles.flatMap((profile) => {
      const isOwner = owner(state, profile.id)?.id === actorId;
      const grant = state.grants.find((g) => g.accountId === actorId && g.candidateId === profile.id && g.status === "approved");
      if (!isOwner && !grant) return [];
      return [{
        profile: this.publicProfile(profile),
        relation: isOwner ? "self" : grant.relation,
        relationDetails: isOwner ? "" : grant.relationDetails,
        level: isOwner ? "candidate" : grant.level,
        permissions: {
          edit: can(state, "edit", actorId, profile.id),
          send: profile.status === "active" && can(state, "send", actorId, profile.id),
          publish: isOwner,
          approve: isOwner,
        },
      }];
    });
    return { account: this.accountProjection(account), membership: this.isMember(actorId) ? "member" : "setup", catalogueReviewer: this.catalogue.isReviewer(actorId), staffRoles: this.staff.roles(actorId), grants: this.listGrants(actorId).items, represented };
  }
  publicProfile(data) {
    // Pick known profile fields rather than ever returning account/auth records or arbitrary JSON.
    data = this.catalogue.profile(data);
    const keys = ["id", "name", "gender", "dob", "city", "workCity", "job", "education", "family", "familyIds", "variant", "samaj", "height", "work", "company", "marital", "status", "surname", "father", "mother", "contacts", "branches", "about", "formerId", "updatedAt", "siblingSummary", "children", "eventId", "demoOnly"];
    const projection = Object.fromEntries(keys.filter((key) => data[key] !== undefined).map((key) => [key, data[key]]));
    Object.assign(projection, safeProfileExtras(data));
    Object.assign(projection, safeProfileDetails(data));
    // Only server-seeded fictional illustrations may substitute for an uploaded portrait.
    // This stored flag is never accepted from profile API input; demoOnly is not sufficient.
    projection.primaryDemo = data.primaryDemo === true;
    const primary = this.db.prepare("SELECT id FROM profile_media WHERE candidate_id=? AND kind='photo' AND category='personal' ORDER BY position,id LIMIT 1").get(data.id);
    if (primary) projection.primaryPhotoId = primary.id;
    return projection;
  }
  listProfiles(actorId, query = {}) {
    this.requireMember(actorId);
    const { filters, q, limit, offset } = searchInput(query), state = this.state(actorId);
    const entries = this.catalogue.entries(), familyFilter = filters.family;
    // Shared visibility filters run first, before catalogue search terms can add matches.
    delete filters.family;
    state.profiles = state.profiles.map(profile => this.catalogue.profile(profile));
    let eligible = searchProfiles(state, filters, "");
    if (familyFilter) {
      const selected = entries.find(entry => entry.id === familyFilter) ?? resolveParivaar(entries, familyFilter);
      eligible = eligible.filter(profile => selected
        ? Object.values(profile.familyIds).includes(selected.id)
        : Object.values(profile.branches).some(value => normalizeCatalogueName(value) === normalizeCatalogueName(familyFilter)));
    }
    const searched = new Set(searchProfiles({ ...state, profiles: eligible }, filters, q).map(profile => profile.id));
    const normalized = normalizeCatalogueName(q);
    const profiles = eligible.filter(profile => searched.has(profile.id) || (normalized && Object.values(profile.familyIds).some(id => {
      const entry = entries.find(item => item.id === id);
      return entry && catalogueLabels(entry).some(label => normalizeCatalogueName(label).includes(normalized));
    })));
    return { items: profiles.slice(offset, offset + limit).map((p) => this.publicProfile(p)), total: profiles.length, limit, offset };
  }
  visibleProfile(actorId, id) {
    this.requireMember(actorId);
    const row = this.db.prepare(`
      SELECT p.owner_id, p.status, p.data, g.level
      FROM profiles p
      LEFT JOIN grants g ON g.candidate_id=p.id AND g.account_id=? AND g.status='approved'
      WHERE p.id=? AND (p.status='active' OR p.owner_id=? OR g.level IS NOT NULL)
    `).get(actorId, id, actorId);
    if (!row) fail(404, "not_found");
    return row;
  }
  getProfile(actorId, id) {
    const row = this.visibleProfile(actorId, id);
    const profile = parse(row.data), state = this.state(actorId, id);
    return { profile: this.publicProfile(profile), recipients: profile.status === "active" ? recipients(state, id).map((a) => this.participant(state, a.id, id)) : [] };
  }
  authorizeMediaEdit(actorId, candidateId, kind = "photo") {
    const profile = this.visibleProfile(actorId, candidateId);
    if (profile.owner_id !== actorId && (kind !== "photo" || profile.level !== "full")) fail(403, "permission");
  }
  requirePersonalPhoto(candidateId, storedProfile, excludingFileId = "") {
    if (storedProfile.primaryDemo === true) return;
    const personal = this.db.prepare("SELECT 1 AS present FROM profile_media WHERE candidate_id=? AND kind='photo' AND category='personal' AND id<>? LIMIT 1").get(candidateId, excludingFileId);
    if (!personal) fail(409, "personal_photo_required", ["personalPhoto"]);
  }
  mediaManifest(candidateId, actorId) {
    const rows = this.db.prepare(`
      SELECT id,kind,mime_type AS mimeType,length(content) AS size,uploaded_at AS uploadedAt,category,caption
      FROM profile_media WHERE candidate_id=? AND kind='photo' ORDER BY CASE WHEN category='personal' THEN 0 ELSE 1 END,position,id
    `).all(candidateId);
    const manifest = { photos: [], biodata: null };
    for (const { kind, ...metadata } of rows) {
      metadata.uploadedAt = new Date(metadata.uploadedAt).toISOString();
      if (kind === "photo") manifest.photos.push(metadata);
    }
    return { ...manifest, ...this.biodata.manifest(candidateId, actorId) };
  }
  listMedia(token, candidateId) {
    return this.transaction(() => {
      const actorId = this.authenticate(token);
      this.visibleProfile(actorId, candidateId);
      return this.mediaManifest(candidateId, actorId);
    }, { readOnly: true });
  }
  getMedia(token, candidateId, fileId) {
    const row = this.transaction(() => {
      const actorId = this.authenticate(token);
      this.visibleProfile(actorId, candidateId);
      const media = this.db.prepare("SELECT kind,mime_type AS mimeType, content FROM profile_media WHERE id=? AND candidate_id=?").get(fileId, candidateId);
      if (media?.kind === "photo") return media;
      if (!this.biodata.canRead(candidateId, actorId, fileId)) fail(404, "not_found");
      return media ?? this.db.prepare("SELECT 'application/pdf' AS mimeType,content FROM biodata_documents WHERE id=? AND candidate_id=?").get(fileId, candidateId);
    }, { readOnly: true });
    if (!row) fail(404, "not_found");
    const { content, mimeType } = row;
    return { mimeType, data: Buffer.from(content.buffer, content.byteOffset, content.byteLength).toString("base64") };
  }
  storeMedia(token, candidateId, kind, content, input = {}) {
    const { category, caption } = mediaMetadata(kind, input);
    return this.transaction(() => {
      const actorId = this.authenticate(token);
      this.authorizeMediaEdit(actorId, candidateId, kind);
      const fingerprint = digest(content);
      const duplicate = this.db.prepare("SELECT id,category FROM profile_media WHERE candidate_id=? AND kind=? AND fingerprint=?").get(candidateId, kind, fingerprint);
      if (duplicate) {
        if (kind === "photo" && duplicate.category !== category) fail(409, "media_duplicate_category");
        if (kind === "biodata") this.biodata.selectUploaded(candidateId, duplicate.id);
        return this.mediaManifest(candidateId, actorId);
      }
      let position = 0;
      if (kind === "photo") {
        const total = this.db.prepare("SELECT count(*) AS size FROM profile_media WHERE candidate_id=? AND kind='photo'").get(candidateId).size;
        if (total >= MAX_PROFILE_PHOTOS) fail(409, "photo_limit");
        position = this.db.prepare("SELECT count(*) AS size FROM profile_media WHERE candidate_id=? AND kind='photo' AND category=?").get(candidateId, category).size;
      } else {
        this.db.prepare("DELETE FROM profile_media WHERE candidate_id=? AND kind='biodata'").run(candidateId);
      }
      const mimeType = kind === "photo" ? "image/jpeg" : "application/pdf";
      const id = randomUUID();
      this.db.prepare(`
        INSERT INTO profile_media(id,candidate_id,kind,position,mime_type,content,fingerprint,uploaded_at,category,caption)
        VALUES (?,?,?,?,?,?,?,?,?,?)
      `).run(id, candidateId, kind, position, mimeType, content, fingerprint, this.now(), category, caption);
      if (kind === "biodata") this.biodata.selectUploaded(candidateId, id);
      return this.mediaManifest(candidateId, actorId);
    });
  }
  changeMedia(token, candidateId, fileId, input) {
    object(input, ["action", "caption", "direction"]);
    const action = oneOf(input.action, ["remove", "makePrimary", "caption", "move"], "action");
    object(input, action === "caption" ? ["action", "caption"] : action === "move" ? ["action", "direction"] : ["action"]);
    let caption, direction;
    if (action === "caption") {
      if (!Object.hasOwn(input, "caption")) fail(400, "validation", ["caption"]);
      try { caption = normalizePhotoCaption(input.caption); } catch { fail(400, "validation", ["caption"]); }
    }
    if (action === "move") direction = oneOf(input.direction, ["earlier", "later"], "direction");
    if (this.db.prepare("SELECT 1 FROM biodata_documents WHERE id=? AND candidate_id=?").get(fileId, candidateId)) return this.biodata.remove(token, candidateId, fileId, input);
    return this.transaction(() => {
      const actorId = this.authenticate(token);
      this.authorizeMediaEdit(actorId, candidateId);
      const file = this.db.prepare("SELECT kind,category FROM profile_media WHERE id=? AND candidate_id=?").get(fileId, candidateId);
      if (!file) fail(404, "not_found");
      this.authorizeMediaEdit(actorId, candidateId, file.kind);
      if (action === "remove" && file.kind === "photo" && file.category === "personal") {
        const row = this.db.prepare("SELECT status,data FROM profiles WHERE id=?").get(candidateId);
        if (row.status === "active") this.requirePersonalPhoto(candidateId, parse(row.data), fileId);
      }
      if (action === "remove") this.db.prepare("DELETE FROM profile_media WHERE id=?").run(fileId);
      else if (file.kind !== "photo") fail(400, "validation", ["action"]);
      if (action === "makePrimary" && file.category !== "personal") fail(400, "validation", ["action"]);
      if (action === "caption") this.db.prepare("UPDATE profile_media SET caption=? WHERE id=?").run(caption, fileId);
      if (file.kind === "photo" && action !== "caption") {
        const photoIds = this.db.prepare("SELECT id FROM profile_media WHERE candidate_id=? AND kind='photo' AND category=? ORDER BY position,id").all(candidateId, file.category).map((photo) => photo.id);
        if (action === "makePrimary") { photoIds.splice(photoIds.indexOf(fileId), 1); photoIds.unshift(fileId); }
        if (action === "move") {
          const index = photoIds.indexOf(fileId), target = index + (direction === "earlier" ? -1 : 1);
          if (target >= 0 && target < photoIds.length) [photoIds[index], photoIds[target]] = [photoIds[target], photoIds[index]];
        }
        const reorder = this.db.prepare("UPDATE profile_media SET position=? WHERE id=?");
        photoIds.forEach((id, position) => reorder.run(position, id));
      }
      return this.mediaManifest(candidateId, actorId);
    });
  }
  participant(state, accountId, candidateId) {
    const account = state.accounts.find((a) => a.id === accountId), profile = state.profiles.find((p) => p.id === candidateId);
    const isOwner = owner(state, candidateId)?.id === accountId;
    const grant = state.grants.find((g) => g.accountId === accountId && g.candidateId === candidateId && g.status === "approved");
    return {
      id: account.id,
      name: account.name,
      candidateId,
      candidateName: profile.name,
      relation: relationFor(state, accountId, candidateId),
      relationDetails: isOwner ? "" : (grant?.relationDetails ?? ""),
    };
  }
  interestContext(actorId, toCandidateId, query) {
    this.requireMember(actorId);
    object(query, ["fromCandidateId"]);
    const fromCandidateId = text(query.fromCandidateId, "fromCandidateId", { required: true });
    // Keep the preview internally consistent while another connection may approve/revoke/send.
    return this.transaction(() => {
      const state = this.state(actorId, fromCandidateId);
      if (!can(state, "view", actorId, fromCandidateId)) fail(403, "permission");
      const source = state.profiles.find((p) => p.id === fromCandidateId), target = state.profiles.find((p) => p.id === toCandidateId);
      if (!target || target.status !== "active") fail(404, "not_found");
      if (fromCandidateId === toCandidateId) fail(400, "same_candidate");
      const used = this.db.prepare("SELECT used FROM pair_quotas WHERE from_candidate_id=? AND to_candidate_id=?").get(fromCandidateId, toCandidateId)?.used ?? 0;
      const remaining = Math.max(0, 3 - used), closed = state.blockedPairs.includes(pairKey(fromCandidateId, toCandidateId));
      return {
        fromCandidateId,
        toCandidateId,
        remaining,
        closed,
        canSend: source.status === "active" && !closed && remaining > 0 && can(state, "send", actorId, fromCandidateId),
        sender: this.participant(state, actorId, fromCandidateId),
        recipients: recipients(state, toCandidateId).map((recipient) => ({
          ...this.participant(state, recipient.id, toCandidateId),
          audience: audience(state, actorId, fromCandidateId, recipient.id, toCandidateId).map((id) => {
            const account = state.accounts.find((a) => a.id === id);
            return { id: account.id, name: account.name };
          }),
        })),
      };
    });
  }
  listSaved(actorId, query = {}) {
    object(query, []);
    return this.transaction(() => {
      this.requireMember(actorId);
      const rows = this.db.prepare(`
        SELECT p.data FROM saved_profiles s JOIN profiles p ON p.id=s.candidate_id
        WHERE s.account_id=? AND (
          p.status='active' OR p.owner_id=? OR EXISTS (
            SELECT 1 FROM grants g WHERE g.candidate_id=p.id AND g.account_id=? AND g.status='approved'
          )
        )
        ORDER BY s.created_at DESC,p.id
      `).all(actorId, actorId, actorId);
      return { items: rows.map((row) => this.publicProfile(parse(row.data))) };
    });
  }
  setSaved(actorId, candidateId, input) {
    object(input, ["saved"]);
    if (typeof input.saved !== "boolean") fail(400, "validation", ["saved"]);
    return this.transaction(() => {
      // Apply current membership and profile visibility to both setting and clearing a bookmark.
      this.getProfile(actorId, candidateId);
      if (input.saved) this.db.prepare("INSERT OR IGNORE INTO saved_profiles(account_id,candidate_id,created_at) VALUES (?,?,?)").run(actorId, candidateId, this.now());
      else this.db.prepare("DELETE FROM saved_profiles WHERE account_id=? AND candidate_id=?").run(actorId, candidateId);
      return { candidateId, saved: input.saved };
    });
  }
  idempotent(actorId, key, operation, input, fn) {
    requestKey(key);
    // Canonicalize recursively so nested profile changes participate in retry identity.
    const sort = (v) => Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v;
    const fingerprint = digest(JSON.stringify(sort(input)));
    const existing = this.db.prepare("SELECT * FROM idempotency WHERE actor_id=? AND request_key=?").get(actorId, key);
    if (existing) {
      if (existing.operation !== operation || existing.fingerprint !== fingerprint) fail(409, "idempotency_conflict");
      return parse(existing.response);
    }
    const result = fn();
    this.db.prepare("INSERT INTO idempotency VALUES (?,?,?,?,?)").run(actorId, key, operation, fingerprint, JSON.stringify(result));
    return result;
  }
  createProfile(actorId, input, key, token) {
    this.account(actorId);
    return this.transaction(() => {
      if (token !== undefined) actorId = this.authenticate(token);
      return this.idempotent(actorId, key, "createProfile", input, () => {
      if (this.account(actorId).candidate_id) fail(409, "candidate_already_exists");
      const data = this.catalogue.profile(profileInput(input, null, new Date(this.now())));
      // A new candidate must save a paused draft before uploading authenticated media.
      if (data.status === "active") this.requirePersonalPhoto("", data);
      const number = this.db.prepare("UPDATE counters SET value=value+1 WHERE name='candidate' RETURNING value").get().value;
      const id = `ISH-${number}`, now = this.now();
      const profile = { ...data, id, demoOnly: true, primaryDemo: false, updatedAt: new Date(now).toISOString().slice(0, 10) };
      this.db.prepare("INSERT INTO profiles VALUES (?,?,?,?,?)").run(id, actorId, data.status, JSON.stringify(profile), now);
      this.db.prepare("UPDATE accounts SET candidate_id=? WHERE id=?").run(id, actorId);
      ensureCandidatePerson(this, id, actorId);
      return { profile: this.publicProfile(profile) };
      });
    });
  }
  updateProfile(actorId, id, input, token) {
    if (!input || typeof input !== "object" || Array.isArray(input)) fail(400, "invalid_body");
    return this.transaction(() => {
      if (token !== undefined) actorId = this.authenticate(token);
      const state = this.state(actorId, id);
      if (!can(state, "edit", actorId, id)) fail(403, "permission");
      if (input.status !== undefined && owner(state, id)?.id !== actorId) fail(403, "candidate_only_status_change");
      const old = state.profiles.find((p) => p.id === id);
      const profile = { ...old, ...this.catalogue.profile(profileInput(input, old, new Date(this.now()))), id, updatedAt: new Date(this.now()).toISOString().slice(0, 10) };
      if (input.status === "active") this.requirePersonalPhoto(id, old);
      this.db.prepare("UPDATE profiles SET status=?,data=?,updated_at=? WHERE id=?").run(profile.status, JSON.stringify(profile), this.now(), id);
      return { profile: this.publicProfile(profile) };
    });
  }
  listGrants(actorId) {
    this.account(actorId);
    const items = this.db.prepare("SELECT g.id,g.account_id AS accountId,a.name AS memberName,g.candidate_id AS candidateId,g.relation,g.relation_details AS relationDetails,g.level,g.status FROM grants g JOIN accounts a ON a.id=g.account_id JOIN profiles p ON p.id=g.candidate_id WHERE g.account_id=? OR p.owner_id=? ORDER BY g.id").all(actorId, actorId);
    return { items };
  }
  requestManager(actorId, candidateId, input) {
    object(input, ["relation", "relationDetails", "level"]);
    const relation = oneOf(input.relation, MANAGER_RELATIONS, "relation"), level = oneOf(input.level, LEVELS, "level");
    const relationDetails = text(input.relationDetails, "relationDetails", { required: relation === "relative" });
    this.account(actorId);
    return this.transaction(() => {
      const profile = this.db.prepare("SELECT * FROM profiles WHERE id=?").get(candidateId);
      if (!profile || profile.status === "closed") fail(404, "not_found");
      if (profile.owner_id === actorId) fail(400, "cannot_manage_self");
      const existing = this.db.prepare("SELECT * FROM grants WHERE account_id=? AND candidate_id=?").get(actorId, candidateId);
      if (existing && ["approved", "pending"].includes(existing.status)) {
        if (existing.relation !== relation || existing.level !== level || existing.relation_details !== relationDetails) fail(409, "grant_already_exists");
        return { grant: this.listGrants(actorId).items.find((g) => g.id === existing.id) };
      }
      const id = existing?.id ?? randomUUID();
      this.db.prepare("INSERT INTO grants VALUES (?,?,?,?,?,?,?) ON CONFLICT(account_id,candidate_id) DO UPDATE SET relation=excluded.relation,relation_details=excluded.relation_details,level=excluded.level,status='pending'").run(id, actorId, candidateId, relation, relationDetails, level, "pending");
      return { grant: this.listGrants(actorId).items.find((g) => g.id === id) };
    });
  }
  decideGrant(actorId, id, input, token) {
    object(input, ["level", "status", "publish"]);
    const status = oneOf(input.status, ["approved", "declined", "revoked"], "status"), level = oneOf(input.level, LEVELS, "level");
    if (input.publish !== undefined && typeof input.publish !== "boolean") fail(400, "validation", ["publish"]);
    if (input.publish === true && status !== "approved") fail(400, "publish_requires_approval");
    return this.transaction(() => {
      if (token !== undefined) actorId = this.authenticate(token);
      const row = this.db.prepare("SELECT g.*,p.owner_id FROM grants g JOIN profiles p ON p.id=g.candidate_id WHERE g.id=?").get(id);
      if (!row || row.owner_id !== actorId) fail(403, "permission");
      if (input.publish === true) {
        const old = parse(this.db.prepare("SELECT data FROM profiles WHERE id=?").get(row.candidate_id).data);
        const profile = { ...old, ...profileInput({ status: "active" }, old, new Date(this.now())), updatedAt: new Date(this.now()).toISOString().slice(0, 10) };
        this.requirePersonalPhoto(row.candidate_id, old);
        this.db.prepare("UPDATE profiles SET status='active',data=?,updated_at=? WHERE id=?").run(JSON.stringify(profile), this.now(), row.candidate_id);
      }
      this.db.prepare("UPDATE grants SET level=?,status=? WHERE id=?").run(level, status, id);
      return { grant: this.listGrants(actorId).items.find((g) => g.id === id) };
    });
  }
  send(actorId, input, headerKey) {
    object(input, ["fromCandidateId", "toCandidateId", "recipientId", "templateId", "requestId"]);
    for (const key of ["fromCandidateId", "toCandidateId", "recipientId", "templateId"]) text(input[key], key, { required: true });
    const key = requestKey(headerKey ?? input.requestId);
    if (input.requestId && headerKey && input.requestId !== headerKey) fail(400, "idempotency_key_mismatch");
    return this.transaction(() => {
      const state = this.state(actorId, input.fromCandidateId);
      if (!can(state, "send", actorId, input.fromCandidateId)) fail(403, "permission");
      const result = this.idempotent(actorId, key, "sendPing", { ...input, requestId: key }, () => {
        let next;
        try { next = sendPing(state, { ...input, requestId: randomUUID(), now: new Date(this.now()).toISOString() }); }
        catch (error) { fail(["permission", "recipient"].includes(error.message) ? 403 : 409, error.message); }
        const ping = next.pings.at(-1);
        ping.relationDetails = this.participant(state, actorId, input.fromCandidateId).relationDetails;
        ping.recipientRelationDetails = this.participant(state, ping.recipientId, input.toCandidateId).relationDetails;
        if (input.templateId === "contact") ping.contact = state.profiles.find((p) => p.id === input.fromCandidateId).contacts.find((c) => c.preferred) ?? null;
        // The CHECK constraint is a second guard even when two server processes write the same database.
        const used = this.db.prepare("SELECT used FROM pair_quotas WHERE from_candidate_id=? AND to_candidate_id=?").get(input.fromCandidateId, input.toCandidateId)?.used ?? 0;
        if (used >= 3) fail(409, "quota");
        this.db.prepare("INSERT INTO pair_quotas VALUES (?,?,1) ON CONFLICT(from_candidate_id,to_candidate_id) DO UPDATE SET used=used+1").run(input.fromCandidateId, input.toCandidateId);
        this.db.prepare("INSERT INTO pings VALUES (?,?,?,?,?,?,?)").run(ping.id, actorId, ping.recipientId, ping.fromCandidateId, ping.toCandidateId, JSON.stringify(ping), this.now());
        for (const accountId of ping.audience) this.db.prepare("INSERT INTO ping_audience VALUES (?,?)").run(ping.id, accountId);
        return { ping: this.pingProjection(ping), remaining: 2 - used };
      });
      // A retried v1 request may have an older stored response; never infer its missing historical labels.
      return { ...result, ping: { relationDetails: "", recipientRelationDetails: "", ...result.ping } };
    });
  }
  pingProjection(ping) {
    const { requestId, ...safe } = ping;
    return { relationDetails: "", recipientRelationDetails: "", ...safe, audience: ping.audience.map((id) => {
      const row = this.db.prepare("SELECT id,name FROM accounts WHERE id=?").get(id);
      return { id: row.id, name: row.name };
    }) };
  }
  listPings(actorId, query = {}) {
    this.account(actorId);
    object(query, ["limit", "offset"]);
    const { limit, offset } = pagination(query);
    const rows = this.db.prepare("SELECT p.data,r.data AS response FROM pings p JOIN ping_audience a ON a.ping_id=p.id LEFT JOIN ping_responses r ON r.ping_id=p.id WHERE a.account_id=? ORDER BY p.created_at DESC,p.id LIMIT ? OFFSET ?").all(actorId, limit, offset);
    return { items: rows.map((row) => ({ ...this.pingProjection(parse(row.data)), response: row.response ? parse(row.response) : null })), limit, offset };
  }
  getPing(actorId, id) {
    this.account(actorId);
    const row = this.db.prepare("SELECT p.data,r.data AS response FROM pings p JOIN ping_audience a ON a.ping_id=p.id LEFT JOIN ping_responses r ON r.ping_id=p.id WHERE a.account_id=? AND p.id=?").get(actorId, id);
    if (!row) fail(404, "not_found");
    return { ping: { ...this.pingProjection(parse(row.data)), response: row.response ? parse(row.response) : null } };
  }
  respond(actorId, id, input) {
    object(input, ["response"]);
    oneOf(input.response, ["interested", "later", "declined"], "response");
    return this.transaction(() => {
      const state = this.state(actorId), ping = state.pings.find((p) => p.id === id);
      if (!ping || !ping.audience.includes(actorId)) fail(404, "not_found");
      if (!can(state, "send", actorId, ping.toCandidateId)) fail(403, "permission");
      let result;
      try { result = respond(state, id, input.response); }
      catch { fail(403, "permission"); }
      const previous = this.db.prepare("SELECT data FROM ping_responses WHERE ping_id=?").get(id);
      const oldResponse = previous ? parse(previous.data) : null;
      // Repeating the same response is a retry, not a new unread event. A changed
      // response has its own stable revision even if it changes within one millisecond.
      if (oldResponse?.actorId === actorId && oldResponse.response === input.response) return { response: oldResponse };
      const response = { ...result.responses[0], createdAt: new Date(this.now()).toISOString(), notificationVersion: (oldResponse?.notificationVersion ?? 0) + 1 };
      this.db.prepare("INSERT INTO ping_responses VALUES (?,?) ON CONFLICT(ping_id) DO UPDATE SET data=excluded.data").run(id, JSON.stringify(response));
      if (input.response === "declined") this.db.prepare("INSERT OR IGNORE INTO pair_blocks VALUES (?)").run(pairKey(ping.fromCandidateId, ping.toCandidateId));
      return { response };
    });
  }
}
