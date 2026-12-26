import {
  asciiDigits,
  normalizeAdditionalProfileFields,
} from "./profile-fields.mjs";
import { PROFILE_EXTRA_KEYS, normalizeProfileExtras, profileExtrasInput } from "./profile-extras.mjs";
import { PROFILE_DETAIL_KEYS, profileDetailsInput, profileDetailsPatch } from "./profile-details.mjs";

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
  "familyIds",
  "variant",
  "contacts",
  "siblingSummary",
  "children",
  "eventId",
  "socialLinks",
  "parentWork",
  "familyBusiness",
  ...PROFILE_DETAIL_KEYS,
];
export function profilePayload(draft) {
  const withoutDetails = Object.fromEntries(Object.entries(draft).filter(([key]) => !PROFILE_DETAIL_KEYS.includes(key)));
  const source = { ...draft, ...normalizeAdditionalProfileFields(withoutDetails) };
  const extras = profileExtrasInput(draft);
  // Keep a partial patch partial. In particular, editing one social platform
  // or one parent's role must not send empty values for omitted sibling fields.
  const normalizedExtras = normalizeProfileExtras(extras, { familyBusiness: { status: "yes" } });
  const selected = (input, normalized) => Object.fromEntries(Object.keys(input).filter(key => input[key] !== undefined).map(key => [key, input[key] && typeof input[key] === "object" ? selected(input[key], normalized[key]) : normalized[key]]));
  for (const key of PROFILE_EXTRA_KEYS) delete source[key];
  Object.assign(source, selected(extras, normalizedExtras));
  for (const key of PROFILE_DETAIL_KEYS) delete source[key];
  Object.assign(source, profileDetailsPatch(profileDetailsInput(draft)));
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
  catalogueReviewer: false,
  staffRoles: [],
  parivaars: [],
  represented: [],
  grants: [],
  selectedCandidateId: "",
  profiles: [],
  total: 0,
  query: { limit: 20, offset: 0 },
  saved: [],
  pings: [],
  hasMorePings: false,
  pingOffset: 0,
  detail: null,
  interest: null,
  mediaScope: 0,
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
    sendKeys = new Map(),
    familyKeys = new Map(),
    catalogueKeys = new Map(),
    replyKeys = new Map();
  const emit = (changes) => {
    state = { ...state, ...changes };
    for (const listener of listeners) listener();
  };
  const wipe = (error = null) => {
    epoch++;
    client.clearSession();
    createKeys.clear();
    sendKeys.clear();
    familyKeys.clear();
    catalogueKeys.clear();
    replyKeys.clear();
    state = { ...emptyState(), error, mediaScope: state.mediaScope + 1 };
    for (const listener of listeners) listener();
  };
  const authorityIsCurrent = (generation, scope) =>
    generation === epoch && scope === state.mediaScope;
  // A 401 invalidates the same login even if a newer view has replaced the one
  // that started the request. A different login always has a different epoch.
  const loginRejected = (error, generation) => generation === epoch && error?.status === 401;
  const clearPrivateViews = (changes = {}) =>
    emit({
      profiles: [],
      total: 0,
      saved: [],
      pings: [],
      hasMorePings: false,
      pingOffset: 0,
      detail: null,
      interest: null,
      parivaars: [],
      catalogueReviewer: false,
      staffRoles: [],
      mediaScope: state.mediaScope + 1,
      ...changes,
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
      catalogueReviewer: me.catalogueReviewer === true,
      staffRoles: [
        ...(me.catalogueReviewer === true ? ["catalogue_reviewer"] : []),
        ...(Array.isArray(me.staffRoles) && me.staffRoles.includes("matchmaker") ? ["matchmaker"] : []),
      ],
      represented: me.represented,
      grants: me.grants,
      selectedCandidateId,
    };
  };
  async function dashboard(generation, query = state.query) {
    let scope = state.mediaScope;
    try {
      const me = await client.me();
      if (!authorityIsCurrent(generation, scope)) return null;
      const fields = meFields(me);
      // Apply current authority before reading secondary views. A media request can
      // discover lost access while these reads are pending, even under the same login.
      scope++;
      clearPrivateViews({ ...fields, phase: "ready", challenge: null });
      const [profiles, saved, pings, parivaars] = await Promise.all([
        me.membership === "member"
          ? client.listProfiles(query)
          : { items: [], total: 0 },
        me.membership === "member" ? client.listSaved() : { items: [] },
        client.listPings({ limit: 20, offset: 0 }),
        client.listParivaars(),
      ]);
      if (!authorityIsCurrent(generation, scope)) return null;
      if (![profiles.items, saved.items, pings.items, parivaars.items].every(Array.isArray))
        throw failure("invalid_response");
      emit({
        profiles: profiles.items,
        total: profiles.total,
        query,
        saved: saved.items,
        pings: pings.items,
        parivaars: parivaars.items,
        hasMorePings: pings.items.length === 20,
        pingOffset: pings.items.length,
      });
      return me;
    } catch (error) {
      if (!authorityIsCurrent(generation, scope) && !loginRejected(error, generation)) return null;
      throw error;
    }
  }
  async function recover(error, generation) {
    if (generation !== epoch) return;
    if (error?.status === 401 || error?.code === "authentication_required") {
      wipe(safeError(error));
      return;
    }
    let scope = state.mediaScope;
    if (error?.status === 403 || error?.status === 404) {
      scope++;
      clearPrivateViews({ membership: "setup", represented: [], grants: [], selectedCandidateId: "" });
      try {
        const me = await client.me();
        if (authorityIsCurrent(generation, scope)) emit(meFields(me));
      } catch (next) {
        if (loginRejected(next, generation)) {
          wipe(safeError(next));
          return;
        }
      }
    }
    if (authorityIsCurrent(generation, scope)) emit({ error: safeError(error) });
  }
  async function scopedRead(generation, request, apply) {
    const scope = state.mediaScope;
    try {
      const result = await request();
      if (!authorityIsCurrent(generation, scope)) return null;
      apply(result);
      return result;
    } catch (error) {
      if (!authorityIsCurrent(generation, scope) && !loginRejected(error, generation)) return null;
      throw error;
    }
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
  function updatePrimaryPhoto(candidateId, primaryPhotoId) {
    const project = (profile) =>
      profile.id === candidateId ? { ...profile, primaryPhotoId } : profile;
    emit({
      profiles: state.profiles.map(project),
      saved: state.saved.map(project),
      represented: state.represented.map((entry) => ({
        ...entry,
        profile: project(entry.profile),
      })),
      detail: state.detail && { ...state.detail, profile: project(state.detail.profile) },
    });
  }
  async function mediaRequest(work, { candidateId, item = false, write = false } = {}) {
    if (state.phase !== "ready" || !client.hasSession())
      throw failure("authentication_required");
    const generation = epoch;
    const scope = state.mediaScope;
    const current = () => authorityIsCurrent(generation, scope);
    try {
      const result = await work();
      if (!current()) throw failure("authentication_superseded");
      if (write) updatePrimaryPhoto(candidateId, result.photos.find(photo => (photo.category ?? "personal") === "personal")?.id);
      return result;
    } catch (error) {
      if (loginRejected(error, generation)) {
        await recover(error, generation);
        throw error;
      }
      if (!current()) throw failure("authentication_superseded");
      if (error?.status === 404 && item) {
        // A file can be removed while the profile is still visible. Recheck only
        // that profile before invalidating the rest of the signed-in views.
        try {
          await client.getProfile(candidateId);
        } catch (next) {
          if (!current() && !loginRejected(next, generation)) throw failure("authentication_superseded");
          if ([401, 403, 404].includes(next?.status)) await recover(next, generation);
          else clearPrivateViews();
        }
      } else if ([403, 404].includes(error?.status)) {
        await recover(error, generation);
      }
      throw error;
    }
  }
  async function createFamilyRecord(operation, input) {
    const generation = epoch;
    // Keep one key for an uncertain delivery. A confirmed write is complete even
    // if the component's subsequent list/detail refresh fails.
    const fingerprint = JSON.stringify([operation, input]);
    if (!familyKeys.has(fingerprint)) familyKeys.set(fingerprint, requestId());
    try {
      const result = await mediaRequest(() => client[operation](input, familyKeys.get(fingerprint)));
      if (generation === epoch) familyKeys.delete(fingerprint);
      return result;
    } catch (error) {
      if (generation === epoch && error?.status >= 400 && error.status < 500)
        familyKeys.delete(fingerprint);
      throw error;
    }
  }
  async function catalogueMutation(operation, id, input) {
    const generation = epoch;
    const fingerprint = JSON.stringify([operation, id, input]);
    if (!catalogueKeys.has(fingerprint)) catalogueKeys.set(fingerprint, requestId());
    try {
      const result = await mediaRequest(() => id === null
        ? client[operation](input, catalogueKeys.get(fingerprint))
        : client[operation](id, input, catalogueKeys.get(fingerprint)));
      if (generation === epoch) catalogueKeys.delete(fingerprint);
      return result;
    } catch (error) {
      if (generation === epoch && error?.status >= 400 && error.status < 500)
        catalogueKeys.delete(fingerprint);
      throw error;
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
      run((generation) => {
        const next = { limit: 20, offset: 0, ...query };
        return scopedRead(generation, () => client.listProfiles(next), (result) =>
          emit({ profiles: result.items, total: result.total, query: next }),
        );
      }),
    openProfile: (id) =>
      run((generation) => {
        emit({ detail: null, interest: null });
        return scopedRead(generation, () => client.getProfile(id), (detail) => emit({ detail }));
      }),
    previewBiodata: (data) => mediaRequest(() => client.previewBiodata(data)),
    // Support content stays in the focused screen and shares the private-data
    // authority boundary. Retry keys belong to the confirmed UI intent.
    listMatchmakers: () => mediaRequest(() => client.listMatchmakers()),
    listSupportRequests: (query = {}) => mediaRequest(() => client.listSupportRequests(query)),
    createSupportRequest: (input, key) => mediaRequest(() => client.createSupportRequest(input, key)),
    listStaffRequests: (query = {}) => mediaRequest(() => client.listStaffRequests(query)),
    resolveSupportRequest: (id, input, key) => mediaRequest(() => client.resolveSupportRequest(id, input, key)),
    listParivaars: () => mediaRequest(() => client.listParivaars()),
    refreshCatalogue: async () => {
      const generation = epoch, scope = state.mediaScope;
      const result = await mediaRequest(() => client.listParivaars());
      if (!authorityIsCurrent(generation, scope)) throw failure("authentication_superseded");
      if (!Array.isArray(result?.items)) throw failure("invalid_response");
      emit({ parivaars: result.items });
      return result;
    },
    listCatalogueSubmissions: (query = {}) =>
      mediaRequest(() => client.listCatalogueSubmissions(query)),
    listCatalogueReview: (query = {}) =>
      mediaRequest(() => client.listCatalogueReview(query)),
    submitCatalogue: (input) => catalogueMutation("submitCatalogue", null, input),
    decideCatalogue: (id, input) => catalogueMutation("decideCatalogue", id, input),
    getProfileMedia: (id) =>
      mediaRequest(() => client.getProfileMedia(id), { candidateId: id }),
    getMediaFile: (id, fileId) =>
      mediaRequest(() => client.getMediaFile(id, fileId), { candidateId: id, item: true }),
    uploadProfileMedia: (id, kind, data, metadata = {}) =>
      mediaRequest(() => client.uploadProfileMedia(id, kind, data, metadata), { candidateId: id, write: true }),
    updateProfileMedia: (id, fileId, action) =>
      mediaRequest(() => client.updateProfileMedia(id, fileId, action), { candidateId: id, item: true, write: true }),
    generateBiodata: (id, input) =>
      mediaRequest(() => client.generateBiodata(id, input), { candidateId: id, write: true }),
    selectBiodata: (id, fileId) =>
      mediaRequest(() => client.selectBiodata(id, fileId), { candidateId: id, item: fileId !== null, write: true }),
    // Family results live only in the focused screen. Reuse the same authority
    // boundary as private media so a late result cannot cross login/revocation.
    listFamilyPeople: (query = {}) => mediaRequest(() => client.listFamilyPeople(query)),
    listNotifications: (query = {}) => mediaRequest(() => client.listNotifications(query)),
    markNotificationRead: (id) => mediaRequest(() => client.markNotificationRead(id)),
    listShortReplies: (id, query = {}) => mediaRequest(() => client.listShortReplies(id, query)),
    sendShortReply: async (id, { fromCandidateId, body }) => {
      const generation = epoch;
      const input = { fromCandidateId, body };
      const fingerprint = JSON.stringify([id, fromCandidateId, body]);
      // An uncertain delivery must reuse its key. A confirmed write is final;
      // refreshing the focused conversation is a separate read in the UI.
      if (!replyKeys.has(fingerprint)) replyKeys.set(fingerprint, requestId());
      try {
        const result = await mediaRequest(() => client.sendShortReply(id, input, replyKeys.get(fingerprint)));
        if (generation === epoch) replyKeys.delete(fingerprint);
        return result;
      } catch (error) {
        if (generation === epoch && error?.status >= 400 && error.status < 500)
          replyKeys.delete(fingerprint);
        throw error;
      }
    },
    closeReplyConversation: (id, fromCandidateId) =>
      mediaRequest(() => client.closeReplyConversation(id, fromCandidateId)),
    getFamilyPerson: (id, query = {}) => mediaRequest(() => client.getFamilyPerson(id, query)),
    createFamilyPerson: (input) => createFamilyRecord("createFamilyPerson", input),
    updateFamilyPerson: (id, input) => mediaRequest(() => client.updateFamilyPerson(id, input)),
    createFamilyRelationship: (input) => createFamilyRecord("createFamilyRelationship", input),
    decideFamilyRelationship: (id, action) => mediaRequest(() => client.decideFamilyRelationship(id, action)),
    findFamilyPath: (query) => mediaRequest(() => client.findFamilyPath(query)),
    openInterest: (id) =>
      run((generation) => {
        emit({ interest: null });
        const from = state.selectedCandidateId;
        if (!from)
          throw failure("candidate_or_approved_link_required");
        return scopedRead(generation, () => client.interestContext(id, from), (interest) => emit({ interest }));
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
        if (generation === epoch)
          await scopedRead(generation, () => client.listSaved(), (list) => emit({ saved: list.items }));
        return result;
      }),
    loadPing: (id) => run((generation) => scopedRead(
      generation,
      () => client.getPing(id),
      (result) => {
        if (!result?.ping || result.ping.id !== id) throw failure("invalid_response");
        emit({ pings: [result.ping, ...state.pings.filter((ping) => ping.id !== id)] });
      },
    )),
    loadPings: (append = false) =>
      run((generation) => scopedRead(
        generation,
        () => client.listPings({ limit: 20, offset: append ? state.pingOffset : 0 }),
        (result) => emit({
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
            pingOffset: (append ? state.pingOffset : 0) + result.items.length,
          }),
      )),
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
