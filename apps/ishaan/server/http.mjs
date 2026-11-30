import { createServer } from "node:http";
import { IshaanStore } from "./store.mjs";
import { ApiError, fail } from "./validation.mjs";

const DEFAULT_ORIGINS = ["http://localhost:8081", "http://127.0.0.1:8081", "http://localhost:3717", "http://127.0.0.1:3717"];
const loopback = (host) => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(host);
const loopbackOrigin = (value) => {
  try { const url = new URL(value); return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && url.origin === value; }
  catch { return false; }
};
async function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] ?? "")) fail(415, "json_required");
  const length = Number(request.headers["content-length"]);
  if (length > 64 * 1024) fail(413, "body_too_large");
  let size = 0, chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 64 * 1024) fail(413, "body_too_large");
    chunks.push(chunk);
  }
  try {
    const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!result || Array.isArray(result) || typeof result !== "object") fail(400, "invalid_body");
    return result;
  } catch (error) { if (error instanceof ApiError) throw error; fail(400, "invalid_json"); }
}

/** Independent of Expo and its demo actor switcher. All mutation actors derive from bearer sessions. */
export function createIshaanServer({ dbPath = ":memory:", allowDevAuth = false, seed = false, now, allowedOrigins = DEFAULT_ORIGINS } = {}) {
  if (process.env.NODE_ENV === "production") throw new Error("This development API is not enabled for production. Configure real authentication and deployment first.");
  if (!Array.isArray(allowedOrigins) || allowedOrigins.some((origin) => !loopbackOrigin(origin))) throw new Error("Only explicit loopback development origins are allowed.");
  const origins = new Set(allowedOrigins), store = new IshaanStore({ dbPath, allowDevAuth, seed, now });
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
      if (method === "GET" && path === "/api/health") { json(200, { ok: true, mode: "local-development", authentication: allowDevAuth ? "development-otp-no-sms" : "disabled", schemaVersion: 2 }); return; }
      if (method === "POST" && path === "/api/dev/otp/request") { json(200, store.requestOtp(await readJson(request), request.socket.remoteAddress)); return; }
      if (method === "POST" && path === "/api/dev/otp/verify") { json(200, store.verifyOtp(await readJson(request), request.socket.remoteAddress)); return; }
      const auth = request.headers.authorization ?? "";
      if (!/^Bearer [a-f0-9]{64}$/.test(auth)) fail(401, "authentication_required");
      const token = auth.slice(7), actorId = store.authenticate(token);
      const key = request.headers["idempotency-key"];
      if (Array.isArray(key)) fail(400, "invalid_idempotency_key");
      if (method === "GET" && path === "/api/me") { json(200, store.me(actorId)); return; }
      if (method === "POST" && path === "/api/auth/logout") { await readJson(request); json(200, store.logout(token)); return; }
      if (method === "GET" && path === "/api/profiles") { json(200, store.listProfiles(actorId, query)); return; }
      if (method === "POST" && path === "/api/profiles") { json(201, store.createProfile(actorId, await readJson(request), key)); return; }
      const interestContext = path.match(/^\/api\/profiles\/([^/]+)\/interest-context$/);
      if (interestContext && method === "GET") { json(200, store.interestContext(actorId, interestContext[1], query)); return; }
      const profile = path.match(/^\/api\/profiles\/([^/]+)$/);
      if (profile && method === "GET") { json(200, store.getProfile(actorId, profile[1])); return; }
      if (profile && method === "PATCH") { json(200, store.updateProfile(actorId, profile[1], await readJson(request))); return; }
      const manager = path.match(/^\/api\/profiles\/([^/]+)\/manager-requests$/);
      if (manager && method === "POST") { json(201, store.requestManager(actorId, manager[1], await readJson(request))); return; }
      if (method === "GET" && path === "/api/grants") { json(200, store.listGrants(actorId)); return; }
      if (method === "GET" && path === "/api/saved") { json(200, store.listSaved(actorId, query)); return; }
      const saved = path.match(/^\/api\/saved\/([^/]+)$/);
      if (saved && method === "POST") { json(200, store.setSaved(actorId, saved[1], await readJson(request))); return; }
      const grant = path.match(/^\/api\/grants\/([^/]+)\/decision$/);
      if (grant && method === "POST") { json(200, store.decideGrant(actorId, grant[1], await readJson(request))); return; }
      if (method === "POST" && path === "/api/pings") { json(201, store.send(actorId, await readJson(request), key)); return; }
      if (method === "GET" && path === "/api/pings") { json(200, store.listPings(actorId, query)); return; }
      const ping = path.match(/^\/api\/pings\/([^/]+)\/response$/);
      if (ping && method === "POST") { json(200, store.respond(actorId, ping[1], await readJson(request))); return; }
      fail(404, "not_found");
    } catch (error) {
      const known = error instanceof ApiError;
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
