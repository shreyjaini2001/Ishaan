import { createHash, randomUUID } from "node:crypto";
import { fail, object, oneOf, text } from "./validation.mjs";
import { renderBiodata } from "./biodata-renderer.mjs";

const hash = value => createHash("sha256").update(value).digest("hex");
const bytes = value => Buffer.from(value.buffer, value.byteOffset, value.byteLength);
const MAX_PDF_BYTES = 5 * 1024 * 1024;

export function migrateBiodataDocuments(store) {
  store.db.exec(`
    CREATE TABLE biodata_documents (
      id TEXT PRIMARY KEY,
      candidate_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      content BLOB NOT NULL CHECK(length(content) BETWEEN 1 AND 5242880),
      template TEXT NOT NULL CHECK(template IN ('classic','modern')),
      language TEXT NOT NULL CHECK(language IN ('en','hi')),
      source_revision TEXT NOT NULL,
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX biodata_documents_by_candidate ON biodata_documents(candidate_id);
    CREATE TABLE biodata_publications (
      candidate_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
      uploaded_id TEXT REFERENCES profile_media(id) ON DELETE SET NULL,
      generated_id TEXT REFERENCES biodata_documents(id) ON DELETE SET NULL,
      draft_id TEXT REFERENCES biodata_documents(id) ON DELETE SET NULL,
      CHECK(uploaded_id IS NULL OR generated_id IS NULL)
    ) STRICT;
    INSERT INTO biodata_publications(candidate_id,uploaded_id)
      SELECT candidate_id,id FROM profile_media WHERE kind='biodata';
    PRAGMA user_version=10;
  `);
}

/** Owner-only drafts; public downloads always resolve the explicitly selected file. */
export class BiodataDocuments {
  constructor(store) {
    this.store = store;
    this.render = renderBiodata;
    this.inFlight = new Set();
  }
  requireOwner(token, candidateId) {
    const actorId = this.store.authenticate(token);
    this.store.authorizeMediaEdit(actorId, candidateId, "biodata");
    return actorId;
  }
  publication(candidateId) {
    return this.store.db.prepare("SELECT uploaded_id,generated_id,draft_id FROM biodata_publications WHERE candidate_id=?").get(candidateId) ?? {};
  }
  ensure(candidateId) {
    this.store.db.prepare("INSERT INTO biodata_publications(candidate_id) VALUES (?) ON CONFLICT(candidate_id) DO NOTHING").run(candidateId);
  }
  snapshot(candidateId) {
    const stored = this.store.db.prepare("SELECT data FROM profiles WHERE id=?").get(candidateId);
    if (!stored) fail(404, "not_found");
    // This projection never reads account contacts, authentication, graph or messaging tables.
    const profile = this.store.publicProfile(JSON.parse(stored.data));
    for (const key of ["status", "updatedAt", "primaryPhotoId", "primaryDemo", "variant", "demoOnly"]) delete profile[key];
    // Legacy contacts gain default fields and normalized phone separators on their
    // first save. Compare the same published values before and after that save.
    const revisionProfile = { ...profile };
    if (Array.isArray(profile.contacts)) revisionProfile.contacts = profile.contacts.map(contact => ({
      ...contact,
      phone: String(contact.phone ?? "").replace(/[ ()-]/g, ""),
      relationDetails: contact.relationDetails ?? "",
    }));
    const photo = this.store.db.prepare("SELECT id,fingerprint,content FROM profile_media WHERE candidate_id=? AND kind='photo' AND category='personal' ORDER BY position,id LIMIT 1").get(candidateId);
    return { profile, photo: photo ? Buffer.from(bytes(photo.content)) : null, revision: hash(JSON.stringify({ profile: revisionProfile, portrait: photo ? { id: photo.id, fingerprint: photo.fingerprint } : null })) };
  }
  generatedMetadata(candidateId, fileId, revision) {
    if (!fileId) return null;
    const row = this.store.db.prepare("SELECT id,length(content) AS size,created_at,template,language,source_revision FROM biodata_documents WHERE candidate_id=? AND id=?").get(candidateId, fileId);
    if (!row) return null;
    return { id: row.id, mimeType: "application/pdf", size: row.size, uploadedAt: new Date(row.created_at).toISOString(), source: "generated", template: row.template, language: row.language, stale: row.source_revision !== revision };
  }
  uploadedMetadata(candidateId, fileId) {
    const row = this.store.db.prepare("SELECT id,mime_type AS mimeType,length(content) AS size,uploaded_at FROM profile_media WHERE candidate_id=? AND kind='biodata' AND (? IS NULL OR id=?)").get(candidateId, fileId ?? null, fileId ?? null);
    return row ? { id: row.id, mimeType: row.mimeType, size: row.size, uploadedAt: new Date(row.uploaded_at).toISOString(), source: "uploaded" } : null;
  }
  manifest(candidateId, actorId) {
    const publication = this.publication(candidateId);
    const isOwner = this.store.db.prepare("SELECT owner_id FROM profiles WHERE id=?").get(candidateId)?.owner_id === actorId;
    const revision = publication.generated_id || (isOwner && publication.draft_id) ? this.snapshot(candidateId).revision : null;
    const biodata = publication.uploaded_id ? this.uploadedMetadata(candidateId, publication.uploaded_id) : this.generatedMetadata(candidateId, publication.generated_id, revision);
    return { biodata, ...(isOwner ? { biodataOptions: { uploaded: this.uploadedMetadata(candidateId), generated: this.generatedMetadata(candidateId, publication.draft_id, revision) } } : {}) };
  }
  canRead(candidateId, actorId, fileId) {
    const owner = this.store.db.prepare("SELECT owner_id FROM profiles WHERE id=?").get(candidateId)?.owner_id === actorId;
    const publication = this.publication(candidateId);
    return owner || publication.uploaded_id === fileId || publication.generated_id === fileId;
  }
  cleanup(candidateId) {
    const { generated_id: selected, draft_id: draft } = this.publication(candidateId);
    this.store.db.prepare("DELETE FROM biodata_documents WHERE candidate_id=? AND id<>? AND id<>?").run(candidateId, selected ?? "", draft ?? "");
  }
  selectUploaded(candidateId, fileId) {
    this.ensure(candidateId);
    this.store.db.prepare("UPDATE biodata_publications SET uploaded_id=?,generated_id=NULL WHERE candidate_id=?").run(fileId, candidateId);
    this.cleanup(candidateId);
  }
  select(token, candidateId, input) {
    object(input, ["fileId"]);
    const fileId = input.fileId === null ? null : text(input.fileId, "fileId", { required: true, max: 80 });
    return this.store.transaction(() => {
      const actorId = this.requireOwner(token, candidateId);
      this.ensure(candidateId);
      if (fileId === null) this.store.db.prepare("UPDATE biodata_publications SET uploaded_id=NULL,generated_id=NULL WHERE candidate_id=?").run(candidateId);
      else {
        const uploaded = this.uploadedMetadata(candidateId, fileId);
        if (uploaded) this.selectUploaded(candidateId, fileId);
        else {
          const generated = this.generatedMetadata(candidateId, fileId, this.snapshot(candidateId).revision);
          if (!generated) fail(404, "not_found");
          // Retrying an existing selection does not republish or change the immutable file.
          if (generated.stale && this.publication(candidateId).generated_id !== fileId) fail(409, "biodata_stale");
          this.store.db.prepare("UPDATE biodata_publications SET uploaded_id=NULL,generated_id=? WHERE candidate_id=?").run(fileId, candidateId);
        }
      }
      this.cleanup(candidateId);
      return this.store.mediaManifest(candidateId, actorId);
    });
  }
  remove(token, candidateId, fileId, input) {
    object(input, ["action"]);
    oneOf(input.action, ["remove"], "action");
    return this.store.transaction(() => {
      const actorId = this.requireOwner(token, candidateId);
      const row = this.store.db.prepare("SELECT id FROM biodata_documents WHERE id=? AND candidate_id=?").get(fileId, candidateId);
      if (!row) fail(404, "not_found");
      this.store.db.prepare("DELETE FROM biodata_documents WHERE id=?").run(fileId);
      this.cleanup(candidateId);
      return this.store.mediaManifest(candidateId, actorId);
    });
  }
  async generate(token, candidateId, input) {
    object(input, ["template", "language"]);
    const template = oneOf(input.template, ["classic", "modern"], "template");
    const language = oneOf(input.language, ["en", "hi"], "language");
    const source = this.store.transaction(() => {
      const actorId = this.requireOwner(token, candidateId);
      if (this.inFlight.size >= 2 || this.inFlight.has(candidateId)) fail(429, "rate_limited");
      this.store.rate("biodata:generate:all", 30);
      this.store.rate(`biodata:generate:${actorId}`, 10);
      return this.snapshot(candidateId);
    });
    this.inFlight.add(candidateId);
    try {
      let content;
      try { content = await this.render(source.profile, { template, language, photo: source.photo }); }
      catch (error) {
        if (["biodata_unsupported_text", "biodata_too_long", "biodata_photo_invalid"].includes(error?.code)) fail(422, error.code);
        fail(500, "biodata_generation_failed");
      }
      if (!Buffer.isBuffer(content) || content.length < 8 || content.length > MAX_PDF_BYTES || !content.subarray(0, 5).equals(Buffer.from("%PDF-"))) fail(500, "biodata_generation_failed");
      return this.store.transaction(() => {
        const actorId = this.requireOwner(token, candidateId);
        if (this.snapshot(candidateId).revision !== source.revision) fail(409, "biodata_source_changed");
        this.ensure(candidateId);
        const id = randomUUID();
        this.store.db.prepare("INSERT INTO biodata_documents(id,candidate_id,content,template,language,source_revision,created_at) VALUES (?,?,?,?,?,?,?)").run(id, candidateId, content, template, language, source.revision, this.store.now());
        this.store.db.prepare("UPDATE biodata_publications SET draft_id=? WHERE candidate_id=?").run(id, candidateId);
        this.cleanup(candidateId);
        return this.store.mediaManifest(candidateId, actorId);
      });
    } finally { this.inFlight.delete(candidateId); }
  }
}
