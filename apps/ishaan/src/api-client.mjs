/** Explicit API adapter for the separately runnable local development service.
 * Connected mode never imports the demo's local state.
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

// Delivery deduplication only; this key is not an authentication credential.
let requestSequence = 0;
export function createRequestId() {
  return `request_${Date.now().toString(36)}_${(++requestSequence).toString(36)}_${Math.random().toString(36).slice(2)}`;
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
    {
      method = "GET",
      body,
      idempotencyKey,
      authenticated = true,
      sessionCheck = true,
    } = {},
  ) {
    const sentToken = authenticated ? token : null;
    const generation = authGeneration;
    if (authenticated && !sentToken)
      throw new IshaanApiError(401, "authentication_required");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${origin}/api${path}`, {
        method,
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
        headers: {
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(sentToken ? { Authorization: `Bearer ${sentToken}` } : {}),
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      let payload;
      try {
        payload = response.status === 204 ? {} : await response.json();
      } catch {
        throw new IshaanApiError(502, "invalid_response");
      }
      if (
        authenticated &&
        sessionCheck &&
        (generation !== authGeneration || token !== sentToken)
      )
        throw new IshaanApiError(409, "authentication_superseded");
      if (!response.ok) {
        if (response.status === 401 && sentToken && token === sentToken)
          token = null;
        const code = payload?.error?.code ?? payload?.error ?? payload?.code;
        const fields = payload?.error?.fields ?? payload?.fields;
        throw new IshaanApiError(
          response.status,
          typeof code === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(code)
            ? code
            : "request_failed",
          Array.isArray(fields)
            ? fields
                .filter(
                  (field) =>
                    typeof field === "string" &&
                    /^[a-zA-Z][a-zA-Z0-9_.]{0,79}$/.test(field),
                )
                .slice(0, 20)
            : [],
        );
      }
      return payload;
    } catch (error) {
      if (error instanceof IshaanApiError) throw error;
      throw new IshaanApiError(
        0,
        controller.signal.aborted ? "timeout" : "network_error",
      );
    } finally {
      clearTimeout(timer);
    }
  }
  const key = (id) => encodeURIComponent(id);
  const mediaPath = (id) => `/profiles/${key(id)}/media`;
  const queryString = (values = {}) => new URLSearchParams(
    Object.entries(values)
      .filter(([, value]) => value !== undefined && value !== null && value !== "")
      .map(([name, value]) => [name, String(value)]),
  ).toString();
  return {
    hasSession: () => token !== null,
    clearSession: () => {
      token = null;
      authGeneration++;
    },
    logout: () => {
      authGeneration++;
      const pending = token
        ? request("/auth/logout", {
            method: "POST",
            body: {},
            sessionCheck: false,
          })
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
    listMatchmakers: () => request("/support/matchmakers"),
    listSupportRequests: (query = {}) =>
      request(`/support/requests?${queryString(query)}`),
    createSupportRequest: (input, requestId) =>
      request("/support/requests", {
        method: "POST", body: input, idempotencyKey: requestId,
      }),
    listStaffRequests: (query = {}) =>
      request(`/staff/requests?${queryString(query)}`),
    resolveSupportRequest: (id, input, requestId) =>
      request(`/staff/requests/${key(id)}/resolve`, {
        method: "POST", body: input, idempotencyKey: requestId,
      }),
    listParivaars: () => request("/catalogue/parivaars"),
    listCatalogueSubmissions: (query = {}) =>
      request(`/catalogue/submissions?${queryString(query)}`),
    submitCatalogue: (input, requestId) =>
      request("/catalogue/submissions", {
        method: "POST", body: input, idempotencyKey: requestId,
      }),
    listCatalogueReview: (query = {}) =>
      request(`/catalogue/review?${queryString(query)}`),
    decideCatalogue: (id, input, requestId) =>
      request(`/catalogue/submissions/${key(id)}/decision`, {
        method: "POST", body: input, idempotencyKey: requestId,
      }),
    health: () => request("/health", { authenticated: false }),
    listProfiles: (filters = {}) =>
      request(
        `/profiles?${new URLSearchParams(
          Object.entries(filters)
            .filter(([, v]) => v !== undefined && v !== null && v !== "")
            .map(([k, v]) => [k, String(v)]),
        )}`,
      ),
    getProfile: (id) => request(`/profiles/${key(id)}`),
    previewBiodata: (data) =>
      request("/biodata/preview", { method: "POST", body: { data } }),
    getProfileMedia: (id) => request(mediaPath(id)),
    getMediaFile: (id, fileId) => request(`${mediaPath(id)}/${key(fileId)}`),
    uploadProfileMedia: (id, kind, data, metadata = {}) =>
      request(mediaPath(id), { method: "POST", body: { ...metadata, kind, data } }),
    updateProfileMedia: (id, fileId, action) =>
      request(`${mediaPath(id)}/${key(fileId)}`, {
        method: "PATCH",
        body: typeof action === "string" ? { action } : action,
      }),
    generateBiodata: (id, { template, language }) =>
      request(`/profiles/${key(id)}/biodata/generate`, {
        method: "POST", body: { template, language },
      }),
    selectBiodata: (id, fileId) =>
      request(`/profiles/${key(id)}/biodata/select`, {
        method: "POST", body: { fileId },
      }),
    listFamilyPeople: (query = {}) => request(`/family/people?${queryString(query)}`),
    getFamilyPerson: (id, query = {}) =>
      request(`/family/people/${key(id)}?${queryString(query)}`),
    createFamilyPerson: (input, requestId) =>
      request("/family/people", { method: "POST", body: input, idempotencyKey: requestId }),
    updateFamilyPerson: (id, input) =>
      request(`/family/people/${key(id)}`, { method: "PATCH", body: input }),
    createFamilyRelationship: (input, requestId) =>
      request("/family/relationships", { method: "POST", body: input, idempotencyKey: requestId }),
    decideFamilyRelationship: (id, action) =>
      request(`/family/relationships/${key(id)}/decision`, { method: "POST", body: { action } }),
    findFamilyPath: (query) => request(`/family/path?${queryString(query)}`),
    interestContext: (id, fromCandidateId) =>
      request(
        `/profiles/${key(id)}/interest-context?fromCandidateId=${key(fromCandidateId)}`,
      ),
    listSaved: () => request("/saved"),
    setSaved: (id, saved) =>
      request(`/saved/${key(id)}`, { method: "POST", body: { saved } }),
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
    listPings: ({ limit = 50, offset = 0 } = {}) =>
      request(
        `/pings?${new URLSearchParams({ limit: String(limit), offset: String(offset) })}`,
      ),
    listNotifications: (query = {}) => request(`/notifications?${queryString(query)}`),
    getPing: (id) => request(`/pings/${key(id)}`),
    listShortReplies: (id, query = {}) => request(`/pings/${key(id)}/replies?${queryString(query)}`),
    sendShortReply: (id, { fromCandidateId, body }, requestId) =>
      request(`/pings/${key(id)}/replies`, {
        method: "POST", body: { fromCandidateId, body }, idempotencyKey: requestId,
      }),
    closeReplyConversation: (id, fromCandidateId) =>
      request(`/pings/${key(id)}/replies/close`, { method: "POST", body: { fromCandidateId } }),
    markNotificationRead: (id) =>
      request(`/notifications/${key(id)}/read`, { method: "POST", body: {} }),
    respondPing: (id, response) =>
      request(`/pings/${key(id)}/response`, {
        method: "POST",
        body: { response },
      }),
  };
}
