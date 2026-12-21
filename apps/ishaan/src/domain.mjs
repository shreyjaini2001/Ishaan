/** Shared, platform-independent prototype rules. Production must run these behind authenticated APIs. */
import {
  asciiDigits,
  normalizeAdditionalProfileFields,
  validateAdditionalProfileFields,
} from "./profile-fields.mjs";
import { displayText } from "./display.mjs";
import { normalizeProfileExtras, profileExtrasInput, safeProfileExtras } from "./profile-extras.mjs";
import { PROFILE_DETAIL_KEYS, normalizeProfileDetails, profileDetailsInput, safeProfileDetails, workCategories } from "./profile-details.mjs";
import { galleryProfileFields, normalizePhotoGallery } from "./gallery.mjs";
export const SCHEMA_VERSION = 2;
export const preferredContact = (profile) =>
  profile?.contacts?.find((c) => c.preferred) ?? profile?.contacts?.[0] ?? null;
const safeGalleryFields = profile => galleryProfileFields(normalizePhotoGallery(profile));
function galleryWriteFields(profile) {
  if (profile.photoGallery !== undefined) return galleryProfileFields(profile.photoGallery);
  if (profile.photos !== undefined) {
    if (!Array.isArray(profile.photos)) throw Object.assign(new Error("validation"), { fields: ["photos"] });
    return galleryProfileFields(profile.photos.map((uri, index) => ({ id: `legacy_photo_${index}`, uri, category: "personal", caption: "" })));
  }
  return galleryProfileFields([]);
}
export const families = ["Baraslay", "Sattu", "Balkhad", "Nanaji"];
export const cities = ["Pune", "Indore", "Bengaluru", "Ahmedabad", "Mumbai"];
export const normalize = (value) =>
  String(value ?? "")
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/g, " ");
export const canonicalSamaj = (value) =>
  ["porwad", "porwaad", "पोरवाड़", "पोरवाड"].includes(normalize(value))
    ? "Porwad"
    : null;
export function ageAt(dob, now = new Date()) {
  const d = new Date(`${dob}T00:00:00Z`);
  if (!dob || Number.isNaN(d.valueOf())) return null;
  return (
    now.getUTCFullYear() -
    d.getUTCFullYear() -
    (now.getUTCMonth() < d.getUTCMonth() ||
    (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())
      ? 1
      : 0)
  );
}
const profile = (
  id,
  name,
  gender,
  dob,
  city,
  job,
  education,
  family,
  variant,
  extra = {},
) => ({
  id,
  name,
  gender,
  dob,
  city,
  job,
  education,
  family,
  variant,
  samaj: "Porwad",
  height: gender === "female" ? 163 : 178,
  work: "employed",
  company: "Example Studio",
  marital: "never",
  status: "active",
  surname: "Jain",
  father: "Prakash Jain",
  mother: "Sunita Jain",
  contacts: [],
  branches: { dada: family, dadi: "Unknown", nana: "Unknown", nani: "Unknown" },
  about: "A fictional profile created to explore the Ishaan experience.",
  photos: [],
  biodata: null,
  formerId: "",
  updatedAt: "2026-11-29",
  ...extra,
});
export function createInitialState() {
  const profiles = [
    profile(
      "ISH-1001",
      "Aarav Jain",
      "male",
      "1997-04-18",
      "Pune",
      "Product designer",
      "B.Des · Design",
      "Baraslay",
      0,
      {
        father: "Suresh Jain",
        mother: "Rekha Jain",
        contacts: [
          {
            name: "Suresh Jain",
            relation: "father",
            phone: "+91 00000 00001",
            accountId: "suresh",
          },
        ],
      },
    ),
    profile(
      "ISH-1002",
      "Ananya Jain",
      "female",
      "1998-08-12",
      "Pune",
      "Architect",
      "B.Arch · Architecture",
      "Sattu",
      1,
      {
        height: 165,
        company: "Atelier Example",
        father: "Vinay Jain",
        mother: "Neeta Jain",
        formerId: "54",
        contacts: [
          {
            name: "Neeta Jain",
            relation: "mother",
            phone: "+91 00000 00002",
            accountId: "neeta",
          },
          {
            name: "Ananya Jain",
            relation: "self",
            phone: "+91 00000 00003",
            accountId: "ananya",
          },
        ],
        branches: {
          dada: "Sattu",
          dadi: "Balkhad",
          nana: "Baraslay",
          nani: "Unknown",
        },
        about:
          "Design, little journeys and long conversations. Looking forward to building a thoughtful life together.",
      },
    ),
    profile(
      "ISH-1003",
      "Kavya Jain",
      "female",
      "1999-02-09",
      "Bengaluru",
      "Product manager",
      "B.E. · Computer science",
      "Balkhad",
      2,
      {
        height: 168,
        company: "Example Labs",
        father: "Deepak Jain",
        mother: "Smita Jain",
        contacts: [
          {
            name: "Kavya Jain",
            relation: "self",
            phone: "+91 00000 00004",
            accountId: "kavya",
          },
        ],
        about:
          "Curious about new places, good books and the people behind every story.",
      },
    ),
    profile(
      "ISH-1004",
      "Rhea Jain",
      "female",
      "1996-06-22",
      "Indore",
      "Chartered accountant",
      "CA · Commerce",
      "Baraslay",
      3,
      {
        height: 160,
        marital: "divorced",
        company: "Example Advisory",
        father: "Nitin Jain",
        mother: "Sarita Jain",
        contacts: [
          {
            name: "Rhea Jain",
            relation: "self",
            phone: "+91 00000 00005",
            accountId: "rhea",
          },
        ],
        about:
          "A fresh chapter, grounded in kindness, family and shared aspirations.",
      },
    ),
    profile(
      "ISH-1005",
      "Nisha Jain",
      "female",
      "2000-01-15",
      "Ahmedabad",
      "Software engineer",
      "M.Tech · Technology",
      "Nanaji",
      4,
      {
        height: 163,
        company: "Example Systems",
        father: "Ramesh Jain",
        mother: "Poonam Jain",
        contacts: [
          {
            name: "Nisha Jain",
            relation: "self",
            phone: "+91 00000 00006",
            accountId: "nisha",
          },
        ],
        about:
          "A little technology, a little music, and plenty of time for family.",
      },
    ),
    profile(
      "ISH-1006",
      "Dev Jain",
      "male",
      "1997-10-24",
      "Pune",
      "Business owner",
      "MBA · Business",
      "Sattu",
      5,
      {
        work: "business",
        height: 180,
        company: "Example Ventures",
        contacts: [
          {
            name: "Dev Jain",
            relation: "self",
            phone: "+91 00000 00007",
            accountId: "dev",
          },
        ],
      },
    ),
    profile(
      "ISH-1007",
      "Mihir Jain",
      "male",
      "1995-03-11",
      "Mumbai",
      "Civil engineer",
      "B.E. · Civil engineering",
      "Balkhad",
      0,
      {
        height: 175,
        company: "Example Infrastructure",
        contacts: [
          {
            name: "Mihir Jain",
            relation: "self",
            phone: "+91 00000 00008",
            accountId: "mihir",
          },
        ],
      },
    ),
  ];
  const accounts = [
    ...profiles.map((p, i) => ({
      id: p.name.split(" ")[0].toLowerCase(),
      name: p.name,
      personId: p.id,
      candidateId: p.id,
      kind: "candidate",
      verification: "demo",
      verificationPhone: `+91 00000 0010${i}`,
    })),
    {
      id: "suresh",
      name: "Suresh Jain",
      personId: "father1",
      kind: "member",
      verification: "demo",
    },
    {
      id: "rekha",
      name: "Rekha Jain",
      personId: "mother1",
      kind: "member",
      verification: "demo",
    },
    {
      id: "neeta",
      name: "Neeta Jain",
      personId: "mother2",
      kind: "member",
      verification: "demo",
    },
    {
      id: "steward",
      name: "Ishaan Steward",
      personId: "steward",
      kind: "admin",
      verification: "demo",
    },
  ];
  const grants = [
    {
      id: "g1",
      accountId: "suresh",
      candidateId: "ISH-1001",
      relation: "father",
      level: "full",
      status: "approved",
    },
    {
      id: "g2",
      accountId: "rekha",
      candidateId: "ISH-1001",
      relation: "mother",
      level: "reader",
      status: "approved",
    },
    {
      id: "g3",
      accountId: "neeta",
      candidateId: "ISH-1002",
      relation: "mother",
      level: "full",
      status: "approved",
    },
  ];
  const nodes = [
    ...profiles.map((p) => ({
      id: p.id,
      name: p.name,
      variant: p.variant,
      deceased: false,
    })),
    { id: "mother1", name: "Rekha Jain", variant: 3 },
    { id: "father1", name: "Suresh Jain", variant: 0 },
    { id: "uncle1", name: "Mahesh Jain", variant: 5 },
    { id: "aunt2", name: "Kusum Jain", variant: 4 },
    { id: "mother2", name: "Neeta Jain", variant: 1 },
    { id: "grandpa", name: "Harish Jain", variant: 0, deceased: true },
  ];
  const edges = [
    ["ISH-1001", "mother1", "mother", "son"],
    ["ISH-1001", "father1", "father", "son"],
    ["mother1", "uncle1", "brother", "sister"],
    ["uncle1", "aunt2", "wife", "husband"],
    ["aunt2", "mother2", "sister", "sister"],
    ["mother2", "ISH-1002", "daughter", "mother"],
    ["father1", "grandpa", "father", "son"],
  ].map((e, i) => ({
    id: `e${i}`,
    from: e[0],
    to: e[1],
    forward: e[2],
    reverse: e[3],
    kind: "family",
    status: "confirmed",
    source: "fictional-demo",
  }));
  edges.push({
    id: "e8",
    from: "father1",
    to: "ISH-1006",
    forward: "family friend",
    reverse: "family friend",
    kind: "social",
    status: "confirmed",
    source: "fictional-demo",
  });
  return {
    version: SCHEMA_VERSION,
    language: null,
    activeAccountId: "aarav",
    representedCandidateId: "ISH-1001",
    profiles: profiles.map((p) => ({
      ...p,
      primaryDemo: true,
      ...safeGalleryFields(p),
      ...normalizeAdditionalProfileFields({
        ...p,
        contacts: p.contacts.map((c, i) => ({ ...c, preferred: i === 0 })),
      }),
    })),
    accounts,
    grants,
    nodes,
    edges,
    saved: { aarav: ["ISH-1003"] },
    pings: [],
    responses: [],
    blockedPairs: [],
    requests: [
      {
        id: "r1",
        kind: "catalogue",
        value: "Balkhadwale",
        canonical: "Balkhad",
        status: "pending",
        submittedBy: "Demo member",
      },
      {
        id: "r2",
        kind: "matchmaker",
        value: "Community volunteer",
        status: "pending",
        submittedBy: "Demo member",
      },
    ],
    draft: null,
    nextId: 1008,
  };
}
export function actor(state, id = state.activeAccountId) {
  return state.accounts.find((a) => a.id === id);
}
// Migrate earlier device-local demos without turning a published family number into login identity.
export function migrateState(saved) {
  if (
    ![1, SCHEMA_VERSION].includes(saved?.version) ||
    !Array.isArray(saved.profiles) ||
    !Array.isArray(saved.accounts) ||
    !Array.isArray(saved.pings)
  )
    throw new Error("incompatible");
  if (saved.version === SCHEMA_VERSION) return { ...saved, profiles: saved.profiles.map(profile => ({ ...profile, ...safeProfileExtras(profile), ...safeProfileDetails(profile), ...safeGalleryFields(profile) })) };
  return {
    ...saved,
    version: SCHEMA_VERSION,
    profiles: saved.profiles.map((p) => {
      const { phone, email, verified, emailVerified, ...publicProfile } = p;
      const contacts = (p.contacts ?? []).map((c, i) => ({
        ...c,
        preferred: c.preferred ?? i === 0,
      }));
      return {
        ...publicProfile,
        ...safeGalleryFields(publicProfile),
        ...normalizeAdditionalProfileFields({ ...publicProfile, ...safeProfileExtras(publicProfile), ...safeProfileDetails(publicProfile), contacts }),
      };
    }),
  };
}
export function owner(state, candidateId) {
  return state.accounts.find((a) => a.candidateId === candidateId);
}
export function grantFor(state, accountId, candidateId) {
  return state.grants.find(
    (g) =>
      g.accountId === accountId &&
      g.candidateId === candidateId &&
      g.status === "approved",
  );
}
export function can(
  state,
  action,
  accountId = state.activeAccountId,
  candidateId = state.representedCandidateId,
) {
  const user = actor(state, accountId);
  if (!user) return false;
  if (action === "admin") return user.kind === "admin";
  if (user.candidateId === candidateId) return true;
  const g = grantFor(state, accountId, candidateId);
  if (!g) return false;
  if (action === "view") return true;
  if (action === "send" || action === "shortlist")
    return ["restricted", "full"].includes(g.level);
  if (action === "edit") return g.level === "full";
  return false;
}
export function representedOptions(state, accountId = state.activeAccountId) {
  return state.profiles.filter(
    (p) =>
      actor(state, accountId)?.candidateId === p.id ||
      state.grants.some(
        (g) =>
          g.candidateId === p.id &&
          g.accountId === accountId &&
          g.status === "approved",
      ),
  );
}
export function relationFor(state, accountId, candidateId) {
  return owner(state, candidateId)?.id === accountId
    ? "self"
    : (grantFor(state, accountId, candidateId)?.relation ?? "member");
}
export function recipients(state, candidateId) {
  return state.accounts.filter(
    (a) =>
      a.candidateId === candidateId ||
      state.grants.some(
        (g) =>
          g.accountId === a.id &&
          g.candidateId === candidateId &&
          g.status === "approved" &&
          ["restricted", "full"].includes(g.level),
      ),
  );
}
export function audience(
  state,
  senderId,
  fromCandidateId,
  recipientId,
  toCandidateId,
) {
  return [
    ...new Set(
      [
        senderId,
        recipientId,
        owner(state, fromCandidateId)?.id,
        owner(state, toCandidateId)?.id,
      ].filter(Boolean),
    ),
  ];
}
export const pairKey = (a, b) => [a, b].sort().join("|");
export const quotaUsed = (state, from, to) =>
  state.pings.filter(
    (p) => p.fromCandidateId === from && p.toCandidateId === to,
  ).length;
export const visiblePings = (state, accountId = state.activeAccountId) =>
  state.pings.filter((p) => p.audience.includes(accountId));
export function sendPing(
  state,
  {
    recipientId,
    toCandidateId,
    templateId,
    requestId,
    now = new Date().toISOString(),
  },
) {
  const senderId = state.activeAccountId,
    fromCandidateId = state.representedCandidateId;
  if (!can(state, "send", senderId, fromCandidateId))
    throw new Error("permission");
  const existing = state.pings.find((p) => p.requestId === requestId);
  if (existing) {
    if (existing.senderId !== senderId) throw new Error("permission");
    return state;
  }
  if (!requestId || !["interest", "call", "contact"].includes(templateId))
    throw new Error("invalid");
  if (
    fromCandidateId === toCandidateId ||
    !state.profiles.some((p) => p.id === toCandidateId && p.status === "active")
  )
    throw new Error("invalid");
  if (!recipients(state, toCandidateId).some((a) => a.id === recipientId))
    throw new Error("recipient");
  if (state.blockedPairs.includes(pairKey(fromCandidateId, toCandidateId)))
    throw new Error("closed");
  if (quotaUsed(state, fromCandidateId, toCandidateId) >= 3)
    throw new Error("quota");
  const source = state.profiles.find((p) => p.id === fromCandidateId);
  if (!source || source.status !== "active") throw new Error("inactive");
  const ping = {
    id: requestId,
    requestId,
    senderId,
    recipientId,
    fromCandidateId,
    toCandidateId,
    templateId,
    createdAt: now,
    senderName: actor(state)?.name,
    relation: relationFor(state, senderId, fromCandidateId),
    fromCandidateName: source.name,
    recipientName: actor(state, recipientId)?.name,
    recipientRelation: relationFor(state, recipientId, toCandidateId),
    toCandidateName: state.profiles.find((p) => p.id === toCandidateId)?.name,
    contact: templateId === "contact" ? preferredContact(source) : null,
    audience: audience(
      state,
      senderId,
      fromCandidateId,
      recipientId,
      toCandidateId,
    ),
  };
  return { ...state, pings: [...state.pings, ping] };
}
export function respond(state, pingId, response) {
  const ping = state.pings.find((p) => p.id === pingId);
  if (!ping || !["interested", "later", "declined"].includes(response))
    throw new Error("invalid");
  if (
    (state.activeAccountId !== ping.recipientId &&
      owner(state, ping.toCandidateId)?.id !== state.activeAccountId) ||
    !can(state, "send", state.activeAccountId, ping.toCandidateId) ||
    !state.profiles.some(profile => profile.id === ping.toCandidateId && profile.status === "active")
  )
    throw new Error("permission");
  const record = {
    pingId,
    response,
    actorId: state.activeAccountId,
    createdAt: new Date().toISOString(),
  };
  return {
    ...state,
    responses: [...state.responses.filter((r) => r.pingId !== pingId), record],
    blockedPairs:
      response === "declined"
        ? [
            ...new Set([
              ...state.blockedPairs,
              pairKey(ping.fromCandidateId, ping.toCandidateId),
            ]),
          ]
        : state.blockedPairs,
  };
}
export function decideGrant(state, grantId, level, status = "approved") {
  const grant = state.grants.find((g) => g.id === grantId);
  if (!grant || owner(state, grant.candidateId)?.id !== state.activeAccountId)
    throw new Error("permission");
  if (
    !["reader", "restricted", "full"].includes(level) ||
    !["approved", "declined", "revoked"].includes(status)
  )
    throw new Error("invalid");
  return {
    ...state,
    grants: state.grants.map((g) =>
      g.id === grantId ? { ...g, level, status } : g,
    ),
  };
}
export function saveProfile(state, id) {
  const saved = state.saved[state.activeAccountId] ?? [];
  return {
    ...state,
    saved: {
      ...state.saved,
      [state.activeAccountId]: saved.includes(id)
        ? saved.filter((x) => x !== id)
        : [...saved, id],
    },
  };
}
export function updateProfile(state, id, changes) {
  if (!can(state, "edit", state.activeAccountId, id))
    throw new Error("permission");
  const { status } = changes;
  const candidateAccount = owner(state, id);
  const isOwner = candidateAccount?.id === state.activeAccountId;
  const identityKeys = ["phone", "email", "verified", "emailVerified"];
  if (!isOwner && identityKeys.some((key) => Object.hasOwn(changes, key)))
    throw new Error("permission");
  const keys = [
    "name",
    "dob",
    "gender",
    "marital",
    "height",
    "city",
    "education",
    "work",
    "job",
    "company",
    "father",
    "mother",
    "family",
    "branches",
    "familyIds",
    "about",
    "photos",
    "photoGallery",
    "primaryDemo",
    "biodata",
    "formerId",
    "variant",
    "workCity",
    "siblingSummary",
    "children",
    "eventId",
    "contacts",
    "socialLinks",
    "parentWork",
    "familyBusiness",
    ...PROFILE_DETAIL_KEYS,
  ];
  const safe = Object.fromEntries(
    keys
      .filter((key) => Object.hasOwn(changes, key))
      .map((key) => [key, changes[key]]),
  );
  const previous = state.profiles.find((p) => p.id === id);
  if (!previous) throw new Error("invalid");
  if (safe.primaryDemo !== undefined && typeof safe.primaryDemo !== "boolean") throw new Error("primaryDemo");
  const gallery = safe.photoGallery !== undefined || safe.photos !== undefined ? galleryWriteFields(safe) : safeGalleryFields(previous);
  const merged = {
    ...previous,
    ...safe,
    ...gallery,
    ...normalizeProfileExtras(profileExtrasInput(safe), previous),
    ...normalizeProfileDetails(profileDetailsInput(safe), previous),
    primaryDemo: safe.primaryDemo === undefined ? previous.primaryDemo === true : safe.primaryDemo,
  };
  const errors = validateDraft(merged, { skipVerification: true, requirePhoto: (status ?? merged.status) === "active" });
  if (errors.length) throw new Error(errors.join(","));
  const normalized = normalizeAdditionalProfileFields(merged);
  let identity = {};
  if (isOwner && identityKeys.some((key) => Object.hasOwn(changes, key))) {
    const candidateDraft = {
      ...merged,
      phone: changes.phone ?? candidateAccount.verificationPhone ?? "",
      email: changes.email ?? candidateAccount.email ?? "",
      verified: changes.verified === true,
      emailVerified: changes.emailVerified === true,
    };
    const identityErrors = validateDraft(candidateDraft);
    if (identityErrors.length) throw new Error(identityErrors.join(","));
    identity = {
      verificationPhone: candidateDraft.phone,
      email: candidateDraft.email,
      emailVerified: candidateDraft.emailVerified,
    };
  }
  if (status !== undefined && owner(state, id)?.id !== state.activeAccountId)
    throw new Error("permission");
  if (status !== undefined && !["active", "paused", "closed"].includes(status))
    throw new Error("invalid");
  return {
    ...state,
    profiles: state.profiles.map((p) =>
      p.id === id
        ? {
            ...p,
            ...safe,
            ...normalized,
            ...gallery,
            primaryDemo: merged.primaryDemo,
            ...(status ? { status } : {}),
            updatedAt: new Date().toISOString().slice(0, 10),
          }
        : p,
    ),
    accounts: state.accounts.map((a) =>
      a.id === candidateAccount?.id
        ? { ...a, ...identity, ...(safe.name ? { name: safe.name } : {}) }
        : a,
    ),
    nodes: state.nodes.map((n) =>
      n.id === id && safe.name ? { ...n, name: safe.name } : n,
    ),
  };
}
export function validateDraft(draft, { skipVerification = false, requirePhoto = true } = {}) {
  const errors = [];
  let gallery;
  try { gallery = galleryWriteFields(draft); } catch (error) { errors.push(...(error.fields ?? ["photoGallery"])); }
  // Explicit illustrations belong to the fictional preview only. The connected
  // service checks its stored personal-photo records before publication.
  if (requirePhoto && draft.primaryDemo !== true && !gallery?.photos.length) errors.push("photo");
  for (const key of [
    "name",
    "dob",
    "gender",
    "marital",
    "city",
    "education",
    "work",
    ...(!skipVerification ? ["phone"] : []),
  ])
    if (!String(draft[key] ?? "").trim()) errors.push(key);
  const age = ageAt(draft.dob);
  if (
    age === null ||
    age < 18 ||
    age > 100 ||
    new Date(`${draft.dob}T00:00:00Z`).toISOString?.().slice(0, 10) !==
      draft.dob
  )
    errors.push("dob");
  if (
    !skipVerification &&
    (!/^\+?[\d ()-]{10,18}$/.test(draft.phone ?? "") ||
      (draft.phone ?? "").replace(/\D/g, "").length < 10)
  )
    errors.push("phone");
  if (
    !skipVerification &&
    draft.email &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email)
  )
    errors.push("email");
  if (!skipVerification && draft.email && !draft.emailVerified)
    errors.push("emailVerify");
  if (!skipVerification && !draft.verified) errors.push("verify");
  if (!["female", "male"].includes(draft.gender)) errors.push("gender");
  if (!["never", "divorced", "widowed"].includes(draft.marital))
    errors.push("marital");
  if (!workCategories.includes(draft.work))
    errors.push("work");
  if (
    draft.height &&
    (!Number.isFinite(Number(draft.height)) ||
      Number(draft.height) < 100 ||
      Number(draft.height) > 230)
  )
    errors.push("height");
  return [...new Set([...errors, ...validateAdditionalProfileFields(draft)])];
}
export function createCandidate(state, draft) {
  const errors = validateDraft(draft);
  if (errors.length) throw new Error(errors.join(","));
  const id = `ISH-${state.nextId}`,
    accountId = `candidate-${state.nextId}`;
  const p = profile(
    id,
    draft.name.trim(),
    draft.gender,
    draft.dob,
    draft.city,
    draft.job,
    draft.education,
    draft.family || "Unknown",
    draft.variant ?? 0,
    {
      height: draft.height ? Number(draft.height) : null,
      work: draft.work,
      company: draft.company ?? "",
      marital: draft.marital,
      father: draft.father || "Unknown",
      mother: draft.mother || "Unknown",
      ...galleryWriteFields(draft),
      primaryDemo: draft.primaryDemo === true,
      biodata: draft.biodata ?? null,
      formerId: draft.formerId ?? "",
      ...normalizeAdditionalProfileFields(draft),
      familyIds: draft.familyIds ?? { dada: null, dadi: null, nana: null, nani: null },
      branches: draft.branches ?? {
        dada: draft.family || "Unknown",
        dadi: "Unknown",
        nana: "Unknown",
        nani: "Unknown",
      },
      about: draft.about || "",
      demoOnly: true,
    },
  );
  const account = {
    id: accountId,
    name: p.name,
    personId: id,
    candidateId: id,
    kind: "candidate",
    verification: "demo",
    verificationPhone: draft.phone,
    email: draft.email ?? "",
    emailVerified: draft.emailVerified === true,
  };
  return {
    ...state,
    profiles: [...state.profiles, p],
    accounts: [...state.accounts, account],
    nodes: [...state.nodes, { id, name: p.name, variant: p.variant }],
    draft: null,
    nextId: state.nextId + 1,
    activeAccountId: accountId,
    representedCandidateId: id,
  };
}
export function requestManager(
  state,
  { name, relation, level, candidateId, phone, verified },
) {
  if (
    !state.profiles.some((p) => p.id === candidateId) ||
    !name?.trim() ||
    !verified ||
    !phone ||
    ![
      "father",
      "mother",
      "brother",
      "sister",
      "mama",
      "mausi",
      "relative",
    ].includes(relation) ||
    !["reader", "restricted", "full"].includes(level)
  )
    throw new Error("invalid");
  if (!/^\+?[\d ()-]{10,18}$/.test(phone)) throw new Error("invalid");
  const id = `member-${state.accounts.length + 1}`;
  return {
    ...state,
    accounts: [
      ...state.accounts,
      {
        id,
        name: name.trim(),
        personId: id,
        kind: "member",
        verification: "demo",
      },
    ],
    grants: [
      ...state.grants,
      {
        id: `grant-${id}`,
        accountId: id,
        candidateId,
        relation,
        level,
        status: "pending",
      },
    ],
  };
}
export function findPath(
  state,
  from,
  to,
  { social = false, reported = false } = {},
) {
  if (from === to) return [];
  const queue = [{ id: from, path: [] }],
    seen = new Set([from]);
  while (queue.length) {
    const current = queue.shift();
    for (const edge of state.edges) {
      if (
        edge.status !== "confirmed" &&
        !(reported && edge.status === "reported")
      )
        continue;
      if (edge.kind === "social" && !social) continue;
      const next =
        edge.from === current.id
          ? edge.to
          : edge.to === current.id
            ? edge.from
            : null;
      if (!next || seen.has(next)) continue;
      const step = {
        from: current.id,
        to: next,
        label: edge.from === current.id ? edge.forward : edge.reverse,
        status: edge.status,
        kind: edge.kind,
      };
      const path = [...current.path, step];
      if (next === to) return path;
      seen.add(next);
      queue.push({ id: next, path });
    }
  }
  return null;
}
export function addRelationship(state, { from, to, newName, relation }) {
  if (!can(state, "edit") || from !== state.representedCandidateId)
    throw new Error("permission");
  const labels = {
    mother: ["mother", "child"],
    father: ["father", "child"],
    brother: ["brother", "sibling"],
    sister: ["sister", "sibling"],
    spouse: ["spouse", "spouse"],
    friend: ["family friend", "family friend"],
  };
  if (!labels[relation] || (!to && !newName?.trim()) || from === to)
    throw new Error("invalid");
  if (to && !state.nodes.some((n) => n.id === to)) throw new Error("invalid");
  if (
    state.edges.some(
      (e) =>
        (e.from === from && e.to === to) || (e.to === from && e.from === to),
    )
  )
    throw new Error("duplicate");
  if (to && ["mother", "father"].includes(relation)) {
    const ancestors = [to],
      visited = new Set();
    while (ancestors.length) {
      const child = ancestors.shift();
      if (child === from) throw new Error("cycle");
      if (visited.has(child)) continue;
      visited.add(child);
      for (const edge of state.edges) {
        if (["mother", "father"].includes(edge.forward) && edge.from === child)
          ancestors.push(edge.to);
        if (["mother", "father"].includes(edge.reverse) && edge.to === child)
          ancestors.push(edge.from);
      }
    }
  }
  const id = to || `relative-${state.nodes.length + 1}`;
  return {
    ...state,
    nodes: to
      ? state.nodes
      : [...state.nodes, { id, name: newName.trim(), variant: 0 }],
    edges: [
      ...state.edges,
      {
        id: `edge-${state.edges.length + 1}`,
        from,
        to: id,
        forward: labels[relation][0],
        reverse: labels[relation][1],
        kind: relation === "friend" ? "social" : "family",
        status: "reported",
        source: state.activeAccountId,
      },
    ],
  };
}
export function parseQuery(query) {
  const q = normalize(asciiDigits(query)),
    filters = {},
    recognized = [];
  for (const city of cities)
    if (q.includes(normalize(city))) {
      filters.city = city;
      recognized.push(city);
    }
  const hindiCities = {
    पुणे: "Pune",
    इंदौर: "Indore",
    बेंगलुरु: "Bengaluru",
    अहमदाबाद: "Ahmedabad",
    मुंबई: "Mumbai",
  };
  for (const [name, city] of Object.entries(hindiCities))
    if (q.includes(name)) {
      filters.city = city;
      recognized.push(name);
    }
  if (/\b(women|woman|girl|female)\b|लड़की|महिला/.test(q)) {
    filters.gender = "female";
    recognized.push("women");
  } else if (/\b(men|man|boy|male)\b|लड़का|पुरुष/.test(q)) {
    filters.gender = "male";
    recognized.push("men");
  }
  const ages = q.match(/(\d{2})\s*(?:-|–|to|से)\s*(\d{2})/);
  if (ages) {
    filters.minAge = Number(ages[1]);
    filters.maxAge = Number(ages[2]);
    recognized.push(ages[0]);
  }
  if (/divorced|तलाकशुदा/.test(q)) {
    filters.marital = "divorced";
    recognized.push("divorced");
  } else if (/never married|अविवाहित/.test(q)) {
    filters.marital = "never";
    recognized.push("never married");
  }
  if (/business|व्यवसाय/.test(q)) {
    filters.work = "business";
    recognized.push("business");
  } else if (/\bfreelanc(?:e|er|ing)\b|फ्रीलांस|फ्रीलांसर/.test(q)) {
    filters.work = "freelance";
    recognized.push("freelance");
  }
  for (const f of families)
    if (q.includes(normalize(f)) || q.includes(normalize(displayText(f, "hi")))) {
      filters.family = f;
      recognized.push(f);
    }
  const unsupported =
    /salary|income|wealth|skin|colour|color|weight|rich|आय|वजन|रंग|गोरा/.test(
      q,
    );
  // This is deliberately a finite demo parser, not a language model. Preserve unparsed words for transparency.
  const remainder = q
    .replace(/\bfreelanc(?:e|er|ing)\b|फ्रीलांसर|फ्रीलांस/g, " ")
    .replace(/\d{2}\s*(?:-|–|to|से)\s*\d{2}/g, " ")
    .replace(
      /\b(show|find|me|profiles?|in|aged?|age|between|and|from|please|women|woman|girls?|female|men|man|boys?|male|who|are|is|with|working|as|years?|old|never|married|divorced|business)\b/g,
      " ",
    )
    .replace(
      /दिखाओ|दिखाएं|प्रोफाइल|प्रोफ़ाइल|में|उम्र|साल|की|के|लड़की|महिला|लड़का|पुरुष|तलाकशुदा|अविवाहित|व्यवसाय/g,
      " ",
    );
  let rest = remainder;
  for (const value of [...cities, ...families, ...families.map((f) => displayText(f, "hi")), ...Object.keys(hindiCities)])
    rest = rest.replaceAll(normalize(value), " ");
  rest = rest
    .replace(/[,.!?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return {
    filters,
    recognized,
    unsupported,
    unparsed: recognized.length ? rest : "",
    text: recognized.length ? "" : query.trim(),
  };
}
export function searchProfiles(state, filters = {}, text = "") {
  filters = { ...filters };
  for (const key of ["minAge", "maxAge", "minHeight", "maxHeight"])
    if (filters[key] != null) filters[key] = asciiDigits(filters[key]);
  const q = normalize(asciiDigits(text));
  return state.profiles.filter((p) => {
    const age = ageAt(p.dob);
    return (
      p.id !== state.representedCandidateId &&
      p.status === "active" &&
      (!filters.gender || p.gender === filters.gender) &&
      (!filters.city || p.city === filters.city) &&
      (!filters.family || Object.values(p.branches).includes(filters.family)) &&
      (!filters.marital || p.marital === filters.marital) &&
      (!filters.work || p.work === filters.work) &&
      (!filters.minAge || age >= Number(filters.minAge)) &&
      (!filters.maxAge || age <= Number(filters.maxAge)) &&
      (!filters.minHeight ||
        (p.height !== null && p.height >= Number(filters.minHeight))) &&
      (!filters.maxHeight ||
        (p.height !== null && p.height <= Number(filters.maxHeight))) &&
      (!filters.education ||
        normalize(`${p.education} ${displayText(p.education, "hi")}`).includes(normalize(filters.education))) &&
      (!q ||
        normalize(
          asciiDigits(
            [
              p.name,
              p.nameHi,
              p.id,
              p.formerId,
              p.eventId?.code,
              p.eventId?.eventName,
              p.eventId?.year,
              p.father,
              p.mother,
              p.fatherHi,
              p.motherHi,
              p.job,
              p.education,
            ].map((value) => `${value ?? ""} ${displayText(value, "hi")}`).join(" "),
          ),
        ).includes(q))
    );
  });
}
export function reviewRequest(state, id, status) {
  if (!can(state, "admin") || !["approved", "declined"].includes(status))
    throw new Error("permission");
  return {
    ...state,
    requests: state.requests.map((r) => (r.id === id ? { ...r, status } : r)),
  };
}
