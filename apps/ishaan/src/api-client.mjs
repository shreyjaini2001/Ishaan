/** Explicit API adapter for the separately runnable local development service.
 * The demo UI does not automatically connect or upload local state.
 * Session tokens remain in this client's memory and are never persisted.
 */
export class IshaanApiError extends Error {
  constructor(status, code, fields = []) {
    super(code);
    this.name = "IshaanApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function createApiClient({
  baseUrl,
  fetchImpl = globalThis.fetch,
  timeoutMs = 10000,
}) {
  const url = new URL(baseUrl);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
  ) {
    throw new Error(
      "Use HTTPS or an explicit loopback development URL without credentials.",
    );
  }
  const origin = url.href.replace(/\/$/, "");
  let token = null;
  let authGeneration = 0;

  async function request(
    path,
    { method = "GET", body, idempotencyKey, authenticated = true } = {},
  ) {
    const sentToken = authenticated ? token : null;
    if (authenticated && !sentToken)
      throw new IshaanApiError(401, "authentication_required");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${origin}/api${path}`, {
        method,
        credentials: "omit",
        cache: "no-store",
        signal: controller.signal,
        headers: {
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(sentToken ? { Authorization: `Bearer ${sentToken}` } : {}),
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const payload = response.status === 204 ? {} : await response.json();
      if (!response.ok) {
        if (response.status === 401 && sentToken && token === sentToken)
          token = null;
        throw new IshaanApiError(
          response.status,
          payload.error?.code ??
            payload.error ??
            payload.code ??
            "request_failed",
          payload.error?.fields ?? payload.fields ?? [],
        );
      }
      return payload;
    } finally {
      clearTimeout(timer);
    }
  }
  const key = (id) => encodeURIComponent(id);
  return {
    hasSession: () => token !== null,
    clearSession: () => {
      token = null;
      authGeneration++;
    },
    logout: () => {
      authGeneration++;
      const pending = token
        ? request("/auth/logout", { method: "POST", body: {} })
        : Promise.resolve({});
      token = null;
      return pending;
    },
    requestOtp: (phone) =>
      request("/dev/otp/request", {
        method: "POST",
        body: { phone },
        authenticated: false,
      }),
    verifyOtp: async (challengeId, code, name) => {
      const generation = ++authGeneration;
      token = null;
      const payload = await request("/dev/otp/verify", {
        method: "POST",
        body: { challengeId, code, ...(name ? { name } : {}) },
        authenticated: false,
      });
      if (generation !== authGeneration)
        throw new IshaanApiError(409, "authentication_superseded");
      if (typeof payload.token !== "string" || !payload.token)
        throw new IshaanApiError(502, "invalid_session_response");
      token = payload.token;
      const { token: hidden, ...result } = payload;
      return result;
    },
    me: () => request("/me"),
    listProfiles: (filters = {}) =>
      request(
        `/profiles?${new URLSearchParams(
          Object.entries(filters)
            .filter(([, v]) => v !== undefined && v !== null && v !== "")
            .map(([k, v]) => [k, String(v)]),
        )}`,
      ),
    getProfile: (id) => request(`/profiles/${key(id)}`),
    createProfile: (profile, requestId) =>
      request("/profiles", {
        method: "POST",
        body: profile,
        idempotencyKey: requestId,
      }),
    updateProfile: (id, changes) =>
      request(`/profiles/${key(id)}`, { method: "PATCH", body: changes }),
    requestManager: (id, details) =>
      request(`/profiles/${key(id)}/manager-requests`, {
        method: "POST",
        body: details,
      }),
    listGrants: () => request("/grants"),
    decideGrant: (id, decision) =>
      request(`/grants/${key(id)}/decision`, {
        method: "POST",
        body: decision,
      }),
    sendPing: (ping) => request("/pings", { method: "POST", body: ping }),
    listPings: () => request("/pings"),
    respondPing: (id, response) =>
      request(`/pings/${key(id)}/response`, {
        method: "POST",
        body: { response },
      }),
  };
}
