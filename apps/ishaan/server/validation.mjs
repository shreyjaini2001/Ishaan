import { ageAt, canonicalSamaj } from "../src/domain.mjs";
import { asciiDigits } from "../src/profile-fields.mjs";
import { normalizeProfileExtras, profileExtrasInput } from "../src/profile-extras.mjs";
import { PROFILE_DETAIL_KEYS, normalizeProfileDetails, profileDetailsInput, workCategories } from "../src/profile-details.mjs";

export class ApiError extends Error {
  constructor(status, code, fields) {
    super(code);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}
export const fail = (status, code, fields) => { throw new ApiError(status, code, fields); };
export function object(value, allowed) {
  if (!value || Array.isArray(value) || typeof value !== "object") fail(400, "invalid_body");
  if (Object.keys(value).some((key) => !allowed.includes(key))) fail(400, "unknown_fields");
  return value;
}
export function text(value, field, { required = false, max = 120 } = {}) {
  if (value === undefined || value === null) {
    if (required) fail(400, "validation", [field]);
    return "";
  }
  if (typeof value !== "string" || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) fail(400, "validation", [field]);
  const result = value.trim();
  if (required && !result) fail(400, "validation", [field]);
  return result;
}
export function oneOf(value, choices, field) {
  if (!choices.includes(value)) fail(400, "validation", [field]);
  return value;
}
export function normalizePhone(value) {
  if (typeof value !== "string" || value.length > 30 || !/^\+[\d ()-]+$/.test(value.trim())) fail(400, "invalid_phone");
  const phone = value.replace(/[ ()-]/g, "").trim();
  if (!/^\+[1-9]\d{9,14}$/.test(phone)) fail(400, "invalid_phone");
  return phone;
}
export function requestKey(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(value)) fail(400, "idempotency_key_required");
  return value;
}
const RELATIONS = ["self", "father", "mother", "brother", "sister", "mama", "mami", "mausi", "mausa", "chacha", "chachi", "bua", "fufa", "dadaji", "dadiji", "nanaji", "naniji", "relative", "friend"];
export const MANAGER_RELATIONS = RELATIONS.filter((r) => !["self", "friend"].includes(r));
export const LEVELS = ["reader", "restricted", "full"];
const FIELDS = ["name", "dob", "gender", "marital", "city", "workCity", "education", "work", "height", "job", "company", "family", "familyIds", "samaj", "surname", "father", "mother", "about", "formerId", "branches", "variant", "status", "contacts", "siblingSummary", "children", "eventId", "socialLinks", "parentWork", "familyBusiness", ...PROFILE_DETAIL_KEYS];

export function profileInput(input, previous = null, now = new Date()) {
  object(input, FIELDS);
  const data = { ...(previous ?? {}), ...input };
  const result = {};
  try { Object.assign(result, normalizeProfileExtras(profileExtrasInput(input), previous ?? {})); }
  catch (error) { fail(400, "validation", error.fields ?? ["profileExtras"]); }
  try { Object.assign(result, normalizeProfileDetails(profileDetailsInput(input), previous ?? {})); }
  catch (error) { fail(400, "validation", error.fields ?? ["profileDetails"]); }
  for (const key of ["name", "city", "education"]) result[key] = text(data[key], key, { required: true });
  for (const key of ["workCity", "job", "company", "surname", "father", "mother", "formerId"]) result[key] = text(data[key], key);
  result.about = text(data.about, "about", { max: 2000 });
  result.dob = text(data.dob, "dob", { required: true, max: 10 });
  const date = new Date(`${result.dob}T00:00:00Z`), age = ageAt(result.dob, now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result.dob) || !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== result.dob || age < 18 || age > 100) fail(400, "validation", ["dob"]);
  result.gender = oneOf(data.gender, ["female", "male"], "gender");
  result.marital = oneOf(data.marital, ["never", "divorced", "widowed"], "marital");
  result.work = oneOf(data.work, workCategories, "work");
  result.status = oneOf(data.status ?? "paused", ["active", "paused", "closed"], "status");
  result.height = data.height ?? null;
  if (result.height !== null && (typeof result.height !== "number" || !Number.isFinite(result.height) || result.height < 100 || result.height > 230)) fail(400, "validation", ["height"]);
  result.variant = data.variant ?? 0;
  if (!Number.isInteger(result.variant) || result.variant < 0 || result.variant > 5) fail(400, "validation", ["variant"]);
  result.samaj = canonicalSamaj(data.samaj ?? "Porwad");
  if (!result.samaj) fail(400, "validation", ["samaj"]);
  result.family = text(data.family ?? "Unknown", "family", { required: true });
  object(data.branches ?? {}, ["dada", "dadi", "nana", "nani"]);
  const branches = { ...(previous?.branches ?? {}), ...(data.branches ?? { dada: result.family }) };
  result.branches = Object.fromEntries(["dada", "dadi", "nana", "nani"].map((key) => [key, text(branches[key] ?? "Unknown", `branches.${key}`, { required: true })]));
  // Legacy clients can still submit names. An edited name clears its old ID;
  // explicit IDs are validated against the approved catalogue in the store.
  if (input.family !== undefined && input.branches?.dada === undefined) result.branches.dada = result.family;
  result.family = result.branches.dada;
  if (input.familyIds !== undefined) object(input.familyIds, ["dada", "dadi", "nana", "nani"]);
  result.familyIds = { ...(previous?.familyIds ?? {}) };
  for (const branch of ["dada", "dadi", "nana", "nani"]) {
    if (input.branches?.[branch] !== undefined || (branch === "dada" && input.family !== undefined)) delete result.familyIds[branch];
    if (input.familyIds && Object.hasOwn(input.familyIds, branch)) {
      const value = input.familyIds[branch];
      if (value !== null && (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(value))) fail(400, "validation", [`familyIds.${branch}`]);
      result.familyIds[branch] = value;
    }
  }
  if (!Array.isArray(data.contacts) || data.contacts.length < 1 || data.contacts.length > 10) fail(400, "validation", ["contacts"]);
  result.contacts = data.contacts.map((contact) => {
    object(contact, ["name", "relation", "phone", "whatsapp", "preferred", "relationDetails"]);
    if (typeof contact.whatsapp !== "boolean" || typeof contact.preferred !== "boolean") fail(400, "validation", ["contacts"]);
    if (typeof contact.phone !== "string") fail(400, "validation", ["contacts.phone"]);
    return {
      name: text(contact.name, "contacts.name", { required: true }),
      relation: oneOf(contact.relation, RELATIONS, "contacts.relation"),
      // Public contact and sign-in numbers remain distinct even when their formatting is alike.
      phone: normalizePhone(asciiDigits(contact.phone)),
      whatsapp: contact.whatsapp,
      preferred: contact.preferred,
      relationDetails: text(contact.relationDetails, "contacts.relationDetails", { required: contact.relation === "relative" }),
    };
  });
  if (result.contacts.filter((c) => c.preferred).length !== 1) fail(400, "validation", ["contacts.preferred"]);
  const sibling = data.siblingSummary ?? {};
  const countKeys = ["brothersMarried", "brothersUnmarried", "sistersMarried", "sistersUnmarried"];
  object(sibling, countKeys);
  result.siblingSummary = Object.fromEntries(countKeys.map((key) => {
    const value = sibling[key] ?? null;
    if (value !== null && (!Number.isInteger(value) || value < 0 || value > 99)) fail(400, "validation", [`siblingSummary.${key}`]);
    return [key, value];
  }));
  result.children = null;
  if (result.marital !== "never" && data.children) {
    object(data.children, ["status", "count", "details"]);
    const status = oneOf(data.children.status, ["", "none", "yes", "unknown", "notDisclosed"], "children.status");
    const count = data.children.count ?? null;
    if (count !== null && (!Number.isInteger(count) || count < 0 || count > 99)) fail(400, "validation", ["children.count"]);
    if (status === "yes" && count === 0) fail(400, "validation", ["children.count"]);
    if (status !== "yes" && count !== null && count !== 0) fail(400, "validation", ["children.count"]);
    const details = text(data.children.details, "children.details", { max: 500 });
    result.children = { status, count: status === "none" ? 0 : status === "yes" ? count : null, details: status === "yes" ? details : "" };
  }
  result.eventId = null;
  if (data.eventId) {
    object(data.eventId, ["code", "eventName", "year"]);
    const code = text(data.eventId.code, "eventId.code", { required: true, max: 80 });
    const eventName = text(data.eventId.eventName, "eventId.eventName", { required: true, max: 160 });
    const year = text(data.eventId.year, "eventId.year", { required: true, max: 4 });
    if (!/^\d{4}$/.test(year) || Number(year) < 1900 || Number(year) > 2100) fail(400, "validation", ["eventId.year"]);
    result.eventId = { code, eventName, year };
  }
  return result;
}

export function searchInput(query) {
  const allowed = ["q", "gender", "city", "family", "marital", "work", "education", "minAge", "maxAge", "minHeight", "maxHeight", "limit", "offset"];
  object(query, allowed);
  const filters = {};
  for (const key of ["gender", "city", "family", "marital", "work", "education"]) if (query[key]) filters[key] = text(query[key], key);
  for (const key of ["minAge", "maxAge", "minHeight", "maxHeight"]) if (query[key] !== undefined) {
    const value = Number(query[key]), min = key.endsWith("Age") ? 18 : 100, max = key.endsWith("Age") ? 100 : 230;
    if (!Number.isFinite(value) || value < min || value > max) fail(400, "validation", [key]);
    filters[key] = value;
  }
  if (filters.minAge > filters.maxAge || filters.minHeight > filters.maxHeight) fail(400, "validation", ["range"]);
  if (filters.gender) oneOf(filters.gender, ["female", "male"], "gender");
  if (filters.marital) oneOf(filters.marital, ["never", "divorced", "widowed"], "marital");
  if (filters.work) oneOf(filters.work, workCategories, "work");
  return { filters, q: text(query.q, "q", { max: 200 }), ...pagination(query) };
}
export function pagination(query) {
  const limit = query.limit === undefined ? 50 : Number(query.limit), offset = query.offset === undefined ? 0 : Number(query.offset);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 100000) fail(400, "validation", ["pagination"]);
  return { limit, offset };
}
