import {
  asciiDigits,
  normalizeAdditionalProfileFields,
} from "./profile-fields.mjs";

/** The development service is never inferred from a hosted URL or a saved demo. */
export function resolveDevelopmentEndpoint(value) {
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  ) {
    throw new Error("invalid_development_endpoint");
  }
  return url.origin;
}

const profileKeys = [
  "name",
  "dob",
  "gender",
  "marital",
  "city",
  "workCity",
  "education",
  "work",
  "height",
  "job",
  "company",
  "family",
  "samaj",
  "surname",
  "father",
  "mother",
  "about",
  "formerId",
  "branches",
  "variant",
  "contacts",
  "siblingSummary",
  "children",
  "eventId",
];
export function profilePayload(draft) {
  const source = { ...draft, ...normalizeAdditionalProfileFields(draft) };
  source.height =
    draft.height === "" || draft.height == null
      ? null
      : Number(asciiDigits(draft.height));
  // Sign-in identity, flags, IDs, files, actors and permissions never enter profile JSON.
  return Object.fromEntries(
    profileKeys
      .filter((key) => source[key] !== undefined)
      .map((key) => [key, source[key]]),
  );
}
const emptyState = () => ({
  phase: "signedOut",
  busy: false,
  error: null,
  challenge: null,
  account: null,
  membership: "setup",
  represented: [],
  grants: [],
  selectedCandidateId: "",
  profiles: [],
  total: 0,
  query: { limit: 20, offset: 0 },
  saved: [],
  pings: [],
  hasMorePings: false,
  detail: null,
  interest: null,
});
const safeError = (error) => ({
  code:
    typeof error?.code === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(error.code)
      ? error.code
      : "network_error",
  fields: Array.isArray(error?.fields)
    ? error.fields
        .filter(
          (field) =>
            typeof field === "string" &&
            /^[a-zA-Z][a-zA-Z0-9_.]{0,79}$/.test(field),
        )
        .slice(0, 20)
    : [],
});
const failure = (code) => Object.assign(new Error(code), { code });
let keySequence = 0;
const makeKey = () =>
  `request_${Date.now().toString(36)}_${(++keySequence).toString(36)}_${Math.random().toString(36).slice(2)}`;

/** One in-memory authenticated workspace. No tokens, OTPs or private caches are persisted. */
export function createConnectedSession({ client, requestId = makeKey }) {
  let state = emptyState(),
    epoch = 0;
  const listeners = new Set(),
    createKeys = new Map(),
    sendKeys = new Map();
  const emit = (changes) => {
    state = { ...state, ...changes };
    for (const listener of listeners) listener();
  };
  const wipe = (error = null) => {
    epoch++;
    client.clearSession();
    createKeys.clear();
    sendKeys.clear();
    state = { ...emptyState(), error };
    for (const listener of listeners) listener();
  };
  const clearPrivateViews = () =>
    emit({
      profiles: [],
      total: 0,
      saved: [],
      pings: [],
      hasMorePings: false,
      detail: null,
      interest: null,
    });
  const meFields = (me) => {
    if (
      !me?.account?.id ||
      !["member", "setup"].includes(me.membership) ||
      !Array.isArray(me.represented) ||
      !Array.isArray(me.grants)
    )
      throw failure("invalid_response");
    const selectedCandidateId = me.represented.some(
      (entry) => entry.profile.id === state.selectedCandidateId,
    )
      ? state.selectedCandidateId
      : (me.represented[0]?.profile.id ?? "");
    return {
      account: me.account,
      membership: me.membership,
      represented: me.represented,
      grants: me.grants,
      selectedCandidateId,
    };
  };
  async function dashboard(generation, query = state.query) {
    const me = await client.me();
    if (generation !== epoch) return null;
    const fields = meFields(me);
    // Apply current authority before loading secondary views. A failed list request
    // must never leave a revoked grant or its formerly visible profile on screen.
    emit({
      ...fields,
      phase: "ready",
      challenge: null,
      profiles: [],
      total: 0,
      saved: [],
      pings: [],
      hasMorePings: false,
      detail: null,
      interest: null,
    });
    const [profiles, saved, pings] = await Promise.all([
      me.membership === "member"
        ? client.listProfiles(query)
        : { items: [], total: 0 },
      me.membership === "member" ? client.listSaved() : { items: [] },
      client.listPings({ limit: 20, offset: 0 }),
    ]);
    if (generation !== epoch) return null;
    if (![profiles.items, saved.items, pings.items].every(Array.isArray))
      throw failure("invalid_response");
    emit({
      ...fields,
      phase: "ready",
      challenge: null,
      profiles: profiles.items,
      total: profiles.total,
      query,
      saved: saved.items,
      pings: pings.items,
      hasMorePings: pings.items.length === 20,
      detail: null,
      interest: null,
    });
    return me;
  }
  async function recover(error, generation) {
    if (generation !== epoch) return;
    if (error?.status === 401 || error?.code === "authentication_required") {
      wipe(safeError(error));
      return;
    }
    if (error?.status === 403 || error?.status === 404) {
      clearPrivateViews();
      emit({ represented: [], grants: [], selectedCandidateId: "" });
      try {
        const me = await client.me();
        if (generation === epoch) emit(meFields(me));
      } catch (next) {
        if (generation !== epoch) return;
        if (next?.status === 401) {
          wipe(safeError(next));
          return;
        }
      }
    }
    if (generation === epoch) emit({ error: safeError(error) });
  }
  async function run(work, authenticated = true) {
    if (state.busy) return null;
    if (authenticated && (state.phase !== "ready" || !client.hasSession())) {
      wipe({ code: "authentication_required", fields: [] });
      return null;
    }
    const generation = epoch;
    emit({ busy: true, error: null });
    try {
      const result = await work(generation);
      return generation === epoch ? result : null;
    } catch (error) {
      await recover(error, generation);
      return null;
    } finally {
      if (generation === epoch) emit({ busy: false });
    }
  }
  async function afterMutation(generation) {
    if (generation !== epoch) return;
    // A confirmed write stays confirmed if its follow-up refresh fails. The UI must not
    // mistake a refresh error for a failed write and consume another ping on retry.
    emit({ detail: null, interest: null });
    try {
      await dashboard(generation);
    } catch (error) {
      await recover(error, generation);
      if (generation === epoch && error?.status !== 401)
        emit({ error: { code: "refresh_failed", fields: [] } });
    }
  }
  const session = {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    clearError: () => emit({ error: null }),
    closeDetail: () => emit({ detail: null }),
    closeInterest: () => emit({ interest: null }),
    chooseCandidate: (id) => {
      if (
        state.busy ||
        !state.represented.some((entry) => entry.profile.id === id)
      )
        return false;
      emit({ selectedCandidateId: id, detail: null, interest: null });
      return true;
    },
    requestOtp: async (phone) => {
      // Changing the human on a shared device invalidates every pending UI result.
      const revoke = client.logout().catch(() => null);
      wipe();
      return run(async (generation) => {
        await revoke;
        if (generation !== epoch) return null;
        const health = await client.health();
        if (generation !== epoch) return null;
        if (
          health.mode !== "local-development" ||
          health.authentication !== "development-otp-no-sms"
        )
          throw failure("development_auth_unavailable");
        const result = await client.requestOtp(asciiDigits(phone));
        if (generation !== epoch) return null;
        if (
          typeof result.challengeId !== "string" ||
          typeof result.devCode !== "string"
        )
          throw failure("invalid_response");
        emit({
          phase: "challenge",
          challenge: {
            challengeId: result.challengeId,
            devCode: result.devCode,
            expiresAt: result.expiresAt,
          },
        });
        return result;
      }, false);
    },
    verifyOtp: (code, name) =>
      run(async (generation) => {
        if (!state.challenge) throw failure("challenge_required");
        const result = await client.verifyOtp(
          state.challenge.challengeId,
          asciiDigits(code),
          name,
        );
        if (generation !== epoch) return null;
        // Keep authenticated identity even when a later read needs a retry.
        emit({ phase: "ready", challenge: null, account: result.account });
        try {
          await dashboard(generation);
        } catch (error) {
          await recover(error, generation);
        }
        return generation === epoch ? result : null;
      }, false),
    refresh: () => run((generation) => dashboard(generation)),
    search: (query = {}) =>
      run(async (generation) => {
        const next = { limit: 20, offset: 0, ...query };
        const result = await client.listProfiles(next);
        if (generation === epoch)
          emit({ profiles: result.items, total: result.total, query: next });
        return result;
      }),
    openProfile: (id) =>
      run(async (generation) => {
        emit({ detail: null, interest: null });
        const result = await client.getProfile(id);
        if (generation === epoch) emit({ detail: result });
        return result;
      }),
    openInterest: (id) =>
      run(async (generation) => {
        emit({ interest: null });
        if (!state.selectedCandidateId)
          throw failure("candidate_or_approved_link_required");
        const result = await client.interestContext(
          id,
          state.selectedCandidateId,
        );
        if (generation === epoch) emit({ interest: result });
        return result;
      }),
    saveProfile: (draft, id) =>
      run(async (generation) => {
        const payload = profilePayload(draft);
        let result;
        if (id) result = await client.updateProfile(id, payload);
        else {
          const fingerprint = JSON.stringify(payload);
          if (!createKeys.has(fingerprint))
            createKeys.set(fingerprint, requestId());
          result = await client.createProfile(
            payload,
            createKeys.get(fingerprint),
          );
        }
        await afterMutation(generation);
        return result;
      }),
    setStatus: (id, status) =>
      run(async (generation) => {
        const result = await client.updateProfile(id, { status });
        await afterMutation(generation);
        return result;
      }),
    requestManager: (id, details) =>
      run(async (generation) => {
        const result = await client.requestManager(id.trim(), details);
        await afterMutation(generation);
        return result;
      }),
    decideGrant: (id, decision) =>
      run(async (generation) => {
        const result = await client.decideGrant(id, decision);
        await afterMutation(generation);
        return result;
      }),
    toggleSaved: (id, saved) =>
      run(async (generation) => {
        const result = await client.setSaved(id, saved);
        const list = await client.listSaved();
        if (generation === epoch) emit({ saved: list.items });
        return result;
      }),
    loadPings: (append = false) =>
      run(async (generation) => {
        const result = await client.listPings({
          limit: 20,
          offset: append ? state.pings.length : 0,
        });
        if (generation === epoch)
          emit({
            pings: append
              ? [
                  ...new Map(
                    [...state.pings, ...result.items].map((ping) => [
                      ping.id,
                      ping,
                    ]),
                  ).values(),
                ]
              : result.items,
            hasMorePings: result.items.length === 20,
          });
        return result;
      }),
    sendInterest: ({ recipientId, templateId }) =>
      run(async (generation) => {
        const context = state.interest;
        if (
          !context?.canSend ||
          context.fromCandidateId !== state.selectedCandidateId
        )
          throw failure("permission");
        const payload = {
          fromCandidateId: context.fromCandidateId,
          toCandidateId: context.toCandidateId,
          recipientId,
          templateId,
        };
        const fingerprint = JSON.stringify(payload);
        if (!sendKeys.has(fingerprint)) sendKeys.set(fingerprint, requestId());
        let result;
        try {
          result = await client.sendPing({
            ...payload,
            requestId: sendKeys.get(fingerprint),
          });
        } catch (error) {
          // Retain the key after uncertain delivery; deterministic rejections may be corrected.
          if (
            generation === epoch &&
            error?.status >= 400 &&
            error.status < 500
          )
            sendKeys.delete(fingerprint);
          throw error;
        }
        if (generation === epoch) sendKeys.delete(fingerprint);
        await afterMutation(generation);
        return result;
      }),
    respond: (id, response) =>
      run(async (generation) => {
        const result = await client.respondPing(id, response);
        await afterMutation(generation);
        return result;
      }),
    logout: async () => {
      const pending = client.logout();
      wipe();
      const generation = epoch;
      try {
        await pending;
        return true;
      } catch {
        if (generation === epoch)
          emit({ error: { code: "logout_unconfirmed", fields: [] } });
        return false;
      }
    },
    dispose: () => {
      wipe();
      listeners.clear();
    },
  };
  return session;
}
