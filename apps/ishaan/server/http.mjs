import { createServer } from "node:http";
import { IshaanStore, SCHEMA_VERSION } from "./store.mjs";
import { ApiError, fail, object } from "./validation.mjs";
import { readBiodataSuggestions } from "./biodata-extraction.mjs";
import {
  biodataPreviewInput,
  cleanProfilePhoto,
  MAX_MEDIA_JSON_BYTES,
  mediaUploadInput,
} from "./profile-media.mjs";

const DEFAULT_ORIGINS = ["http://localhost:8081", "http://127.0.0.1:8081", "http://localhost:3717", "http://127.0.0.1:3717"];
const loopback = (host) => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(host);
const loopbackOrigin = (value) => {
  try { const url = new URL(value); return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && url.origin === value; }
  catch { return false; }
};
async function readJson(request, maxBytes = 64 * 1024) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] ?? "")) fail(415, "json_required");
  const length = Number(request.headers["content-length"]);
  if (length > maxBytes) fail(413, "body_too_large");
  let size = 0, chunks = [];
  // Stop consuming oversized streams without destroying the socket before sending the error.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) fail(413, "body_too_large");
    chunks.push(chunk);
  }
  try {
    const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!result || Array.isArray(result) || typeof result !== "object") fail(400, "invalid_body");
    return result;
  } catch (error) { if (error instanceof ApiError) throw error; fail(400, "invalid_json"); }
}

async function readMediaJson(request) {
  const deadline = setTimeout(() => request.destroy(), 10_000).unref();
  try {
    return await readJson(request, MAX_MEDIA_JSON_BYTES);
  } finally {
    clearTimeout(deadline);
  }
}

/** Independent of Expo and its demo actor switcher. All mutation actors derive from bearer sessions. */
export function createIshaanServer({ dbPath = ":memory:", allowDevAuth = false, seed = false, now, allowedOrigins = DEFAULT_ORIGINS } = {}) {
  if (process.env.NODE_ENV === "production") throw new Error("This development API is not enabled for production. Configure real authentication and deployment first.");
  if (!Array.isArray(allowedOrigins) || allowedOrigins.some((origin) => !loopbackOrigin(origin))) throw new Error("Only explicit loopback development origins are allowed.");
  const origins = new Set(allowedOrigins), store = new IshaanStore({ dbPath, allowDevAuth, seed, now });
  let mediaInFlight = 0;
  async function runMediaUpload(actorId, work) {
    if (mediaInFlight >= 3) fail(429, "rate_limited");
    store.rateMediaUpload(actorId);
    mediaInFlight++;
    try {
      await work();
    } finally {
      mediaInFlight--;
    }
  }
  const server = createServer({ requestTimeout: 10000, headersTimeout: 5000, maxHeaderSize: 8192 }, async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("Vary", "Origin");
    const json = (status, body) => { response.writeHead(status); response.end(JSON.stringify(body)); };
    try {
      if (!loopback(request.socket.remoteAddress)) fail(403, "loopback_only");
      // Reject DNS rebinding hosts, regardless of whether an Origin header is supplied.
      const host = request.headers.host ?? "";
      if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host)) fail(403, "invalid_host");
      const origin = request.headers.origin;
      if (origin && !origins.has(origin)) fail(403, "origin_not_allowed");
      if (origin) response.setHeader("Access-Control-Allow-Origin", origin);
      if (request.method === "OPTIONS") {
        if (!origin) fail(400, "origin_required");
        response.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,OPTIONS");
        response.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,Idempotency-Key");
        response.writeHead(204); response.end(); return;
      }
      const url = new URL(request.url, "http://localhost"), path = url.pathname, method = request.method;
      const query = Object.fromEntries(url.searchParams);
      if (method === "GET" && path === "/api/health") { json(200, { ok: true, mode: "local-development", authentication: allowDevAuth ? "development-otp-no-sms" : "disabled", schemaVersion: SCHEMA_VERSION }); return; }
      if (method === "POST" && path === "/api/dev/otp/request") { json(200, store.requestOtp(await readJson(request), request.socket.remoteAddress)); return; }
      if (method === "POST" && path === "/api/dev/otp/verify") { json(200, store.verifyOtp(await readJson(request), request.socket.remoteAddress)); return; }
      const auth = request.headers.authorization ?? "";
      if (!/^Bearer [a-f0-9]{64}$/.test(auth)) fail(401, "authentication_required");
      const token = auth.slice(7), actorId = store.authenticate(token);
      const key = request.headers["idempotency-key"];
      if (Array.isArray(key)) fail(400, "invalid_idempotency_key");
      if (method === "GET" && path === "/api/me") { json(200, store.me(actorId)); return; }
      if (method === "POST" && path === "/api/auth/logout") { await readJson(request); json(200, store.logout(token)); return; }
      if (path.startsWith("/api/support/") || path.startsWith("/api/staff/")) {
        if (new Set(url.searchParams.keys()).size !== [...url.searchParams.keys()].length) fail(400, "validation");
        if (method === "GET" && path === "/api/support/matchmakers") { json(200, store.staff.matchmakers(token, query)); return; }
        if (method === "GET" && path === "/api/support/requests") { json(200, store.staff.requests(token, query)); return; }
        if (method === "GET" && path === "/api/staff/requests") { json(200, store.staff.requests(token, query, true)); return; }
        const resolution = path.match(/^\/api\/staff\/requests\/([^/]+)\/resolve$/);
        if (method === "POST" && (path === "/api/support/requests" || resolution)) {
          object(query, []);
          if (resolution) store.staff.requireMatchmaker(actorId);
          const input = await readJson(request);
          const currentActor = store.authenticate(token);
          if (resolution) {
            store.staff.requireMatchmaker(currentActor);
            let id;
            try { id = decodeURIComponent(resolution[1]); } catch { fail(404, "not_found"); }
            json(200, store.staff.resolve(token, id, input, key));
          } else json(201, store.staff.submit(token, input, key));
          return;
        }
        fail(404, "not_found");
      }
      if (path.startsWith("/api/catalogue/")) {
        if (new Set(url.searchParams.keys()).size !== [...url.searchParams.keys()].length) fail(400, "validation");
        if (method === "GET" && path === "/api/catalogue/parivaars") { json(200, store.catalogue.list(token, query)); return; }
        if (method === "GET" && path === "/api/catalogue/submissions") { json(200, store.catalogue.submissions(token, query)); return; }
        if (method === "GET" && path === "/api/catalogue/review") { json(200, store.catalogue.submissions(token, query, true)); return; }
        const decision = path.match(/^\/api\/catalogue\/submissions\/([^/]+)\/decision$/);
        if (method === "POST" && (path === "/api/catalogue/submissions" || decision)) {
          object(query, []);
          if (decision) store.catalogue.requireReviewer(actorId);
          const input = await readJson(request);
          const currentActor = store.authenticate(token);
          if (decision) {
            store.catalogue.requireReviewer(currentActor);
            let id;
            try { id = decodeURIComponent(decision[1]); } catch { fail(404, "not_found"); }
            json(200, store.catalogue.decide(token, id, input, key));
          } else json(201, store.catalogue.submit(token, input, key));
          return;
        }
        fail(404, "not_found");
      }
      if (path === "/api/notifications" || path.startsWith("/api/notifications/")) {
        if (new Set(url.searchParams.keys()).size !== [...url.searchParams.keys()].length) fail(400, "validation");
        if (method === "GET" && path === "/api/notifications") { json(200, store.notifications.list(token, query)); return; }
        const notification = path.match(/^\/api\/notifications\/([^/]+)\/read$/);
        if (method === "POST" && notification) {
          object(query, []);
          const input = await readJson(request);
          store.authenticate(token);
          let eventId;
          try { eventId = decodeURIComponent(notification[1]); } catch { fail(404, "not_found"); }
          json(200, store.notifications.markRead(token, eventId, input)); return;
        }
        fail(404, "not_found");
      }
      if (path.startsWith("/api/family/")) {
        store.requireMember(actorId);
        if (new Set(url.searchParams.keys()).size !== [...url.searchParams.keys()].length) fail(400, "validation");
        if (method === "GET" && path === "/api/family/people") { json(200, store.family.listPeople(token, query)); return; }
        if (method === "GET" && path === "/api/family/path") { json(200, store.family.findPath(token, query)); return; }
        const person = path.match(/^\/api\/family\/people\/([^/]+)$/);
        if (method === "GET" && person) { json(200, store.family.getPerson(token, person[1], query)); return; }
        // Reading a streaming body creates a scheduling boundary. Recheck the bearer here,
        // and again alongside all current workspace permissions inside the write transaction.
        const familyBody = async () => {
          object(query, []);
          const input = await readJson(request);
          store.requireMember(store.authenticate(token));
          return input;
        };
        if (method === "POST" && path === "/api/family/people") { json(201, store.family.createPerson(token, await familyBody(), key)); return; }
        if (method === "PATCH" && person) { json(200, store.family.updatePerson(token, person[1], await familyBody())); return; }
        if (method === "POST" && path === "/api/family/relationships") { json(201, store.family.createRelationship(token, await familyBody(), key)); return; }
        const decision = path.match(/^\/api\/family\/relationships\/([^/]+)\/decision$/);
        if (method === "POST" && decision) { json(200, store.family.decideRelationship(token, decision[1], await familyBody())); return; }
        fail(404, "not_found");
      }
      if (method === "GET" && path === "/api/profiles") { json(200, store.listProfiles(actorId, query)); return; }
      if (method === "POST" && path === "/api/profiles") {
        const input = await readJson(request);
        json(201, store.createProfile(store.authenticate(token), input, key, token)); return;
      }
      if (method === "POST" && path === "/api/biodata/preview") {
        object(query, []);
        await runMediaUpload(actorId, async () => {
          const bytes = biodataPreviewInput(await readMediaJson(request));
          store.authenticate(token);
          const preview = await readBiodataSuggestions(bytes);
          if (response.destroyed) return;
          store.authenticate(token);
          json(200, preview);
        });
        return;
      }
      const biodata = path.match(/^\/api\/profiles\/([^/]+)\/biodata\/(generate|select)$/);
      if (biodata && method === "POST") {
        object(query, []);
        const [, candidateId, action] = biodata;
        store.authorizeMediaEdit(actorId, candidateId, "biodata");
        const input = await readJson(request);
        const result = action === "generate" ? await store.biodata.generate(token, candidateId, input) : store.biodata.select(token, candidateId, input);
        if (!response.destroyed) json(action === "generate" ? 201 : 200, result);
        return;
      }
      const media = path.match(/^\/api\/profiles\/([^/]+)\/media(?:\/([^/]+))?$/);
      if (media) {
        const [, candidateId, fileId] = media;
        object(query, []);
        if (method === "GET" && !fileId) { json(200, store.listMedia(token, candidateId)); return; }
        if (method === "GET" && fileId) { json(200, store.getMedia(token, candidateId, fileId)); return; }
        if (method === "PATCH" && fileId) {
          store.authorizeMediaEdit(actorId, candidateId);
          const input = await readJson(request);
          store.authenticate(token);
          json(200, store.changeMedia(token, candidateId, fileId, input));
          return;
        }
        if (method === "POST" && !fileId) {
          store.authorizeMediaEdit(actorId, candidateId);
          await runMediaUpload(actorId, async () => {
            const { kind, bytes, metadata } = mediaUploadInput(await readMediaJson(request));
            store.authorizeMediaEdit(store.authenticate(token), candidateId, kind);
            const content = kind === "photo" ? await cleanProfilePhoto(bytes) : bytes;
            if (kind === "biodata") await readBiodataSuggestions(bytes);
            if (response.destroyed) return;
            json(201, store.storeMedia(token, candidateId, kind, content, kind === "photo" ? metadata : {}));
          });
          return;
        }
      }
      const interestContext = path.match(/^\/api\/profiles\/([^/]+)\/interest-context$/);
      if (interestContext && method === "GET") { json(200, store.interestContext(actorId, interestContext[1], query)); return; }
      const profile = path.match(/^\/api\/profiles\/([^/]+)$/);
      if (profile && method === "GET") { json(200, store.getProfile(actorId, profile[1])); return; }
      if (profile && method === "PATCH") {
        const input = await readJson(request);
        json(200, store.updateProfile(store.authenticate(token), profile[1], input, token)); return;
      }
      const manager = path.match(/^\/api\/profiles\/([^/]+)\/manager-requests$/);
      if (manager && method === "POST") { json(201, store.requestManager(actorId, manager[1], await readJson(request))); return; }
      if (method === "GET" && path === "/api/grants") { json(200, store.listGrants(actorId)); return; }
      if (method === "GET" && path === "/api/saved") { json(200, store.listSaved(actorId, query)); return; }
      const saved = path.match(/^\/api\/saved\/([^/]+)$/);
      if (saved && method === "POST") { json(200, store.setSaved(actorId, saved[1], await readJson(request))); return; }
      const grant = path.match(/^\/api\/grants\/([^/]+)\/decision$/);
      if (grant && method === "POST") {
        const input = await readJson(request);
        json(200, store.decideGrant(store.authenticate(token), grant[1], input, token)); return;
      }
      if (method === "POST" && path === "/api/pings") { json(201, store.send(actorId, await readJson(request), key)); return; }
      if (method === "GET" && path === "/api/pings") { json(200, store.listPings(actorId, query)); return; }
      const replies = path.match(/^\/api\/pings\/([^/]+)\/replies(\/close)?$/);
      if (replies) {
        if (new Set(url.searchParams.keys()).size !== [...url.searchParams.keys()].length) fail(400, "validation");
        if (method === "GET" && !replies[2]) { json(200, store.replies.list(token, replies[1], query)); return; }
        if (method === "POST") {
          object(query, []);
          const input = await readJson(request);
          store.authenticate(token);
          json(replies[2] ? 200 : 201, replies[2] ? store.replies.close(token, replies[1], input) : store.replies.send(token, replies[1], input, key)); return;
        }
        fail(404, "not_found");
      }
      const pingDetail = path.match(/^\/api\/pings\/([^/]+)$/);
      if (method === "GET" && pingDetail) { object(query, []); json(200, store.getPing(actorId, pingDetail[1])); return; }
      const ping = path.match(/^\/api\/pings\/([^/]+)\/response$/);
      if (ping && method === "POST") { json(200, store.respond(actorId, ping[1], await readJson(request))); return; }
      fail(404, "not_found");
    } catch (error) {
      if (response.destroyed || response.writableEnded) return;
      const known = error instanceof ApiError;
      if (!request.complete) response.setHeader("Connection", "close");
      // Never echo SQL, paths, tokens, input bodies or account contacts in errors/logs.
      json(known ? error.status : 500, { error: { code: known ? error.code : "internal_error", ...(known && error.fields ? { fields: error.fields } : {}) } });
    }
  });
  server.maxRequestsPerSocket = 100;
  return {
    server, store,
    listen(port = 8787) {
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid port.");
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => { server.off("error", reject); resolve(`http://127.0.0.1:${server.address().port}`); });
      });
    },
    close() {
      return new Promise((resolve, reject) => {
        server.close((error) => { store.close(); if (error && error.code !== "ERR_SERVER_NOT_RUNNING") reject(error); else resolve(); });
        server.closeAllConnections();
      });
    },
  };
}
