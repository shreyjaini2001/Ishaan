/** Optional, member-entered descriptions. These fields never create people or graph links. */
import { displayText } from "./display.mjs";
export const PROFILE_DETAIL_KEYS = ["nameHi", "fatherHi", "motherHi", "birthDetails", "communityDetails", "educationHistory", "addresses", "relatives"];
export const birthTimeStatuses = ["", "known", "approximate", "unknown"];
export const communitySects = ["", "digambar", "shwetambar", "other", "unknown"];
export const addressPurposes = ["current", "family", "native", "other"];
export const relativeRelations = ["dadaji", "dadiji", "nanaji", "naniji", "mama", "mami", "mausi", "mausa", "tau", "tai", "chacha", "chachi", "bua", "fufa", "brother", "sister", "cousinBrother", "cousinSister", "jiju", "bhabhi", "other"];
export const relativeSalutations = ["", "shri", "smt", "mr", "mrs", "ms", "dr"];
export const relativeLivingStatuses = ["", "living", "deceased", "unknown"];
export const workCategories = ["employed", "business", "freelance", "studying", "homemaker", "notWorking", "unknown", "other"];
const isRecord = value => !!value && typeof value === "object" && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const digits = value => value.replace(/[\u0966-\u096f]/g, digit => String(digit.charCodeAt(0) - 0x0966));
const EDUCATION_KEYS = ["id", "qualification", "specialization", "institution", "city", "year"];
const ADDRESS_KEYS = ["id", "purpose", "line1", "locality", "city", "district", "state", "country", "pin"];
const RELATIVE_KEYS = ["id", "relation", "relationDetails", "name", "nameHi", "salutation", "livingStatus", "spouseName", "spouseNameHi", "occupation", "organization", "city", "originNote"];
const rowConfigs = {
  educationHistory: { max: 10, keys: EDUCATION_KEYS },
  addresses: { max: 5, keys: ADDRESS_KEYS },
  relatives: { max: 30, keys: RELATIVE_KEYS },
};
export function emptyProfileDetails() {
  return {
    nameHi: "", fatherHi: "", motherHi: "",
    birthDetails: { timeStatus: "", time: "", place: "" },
    communityDetails: { sect: "", sectOther: "", gotra: "" },
    educationHistory: [], addresses: [], relatives: [],
  };
}
function invalid(fields) {
  throw Object.assign(new Error("validation"), { code: "validation", fields: [...new Set(Array.isArray(fields) ? fields : [fields])] });
}
function text(value, field, max = 120, required = false) {
  if (typeof value !== "string" || value.length > max * 4) invalid(field);
  const result = value.normalize("NFC").trim();
  if (/[\p{Cc}\p{Cs}]/u.test(value) || /\p{Cf}/u.test(value.replace(/[\u200c\u200d]/g, "")) || [...result].length > max || (required && !result)) invalid(field);
  return result;
}
function choice(value, choices, field) {
  if (!choices.includes(value)) invalid(field);
  return value;
}
function rowId(value, field) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(value)) invalid(field);
  return value;
}
function checkedObject(value, allowed, field) {
  if (!isRecord(value) || Object.keys(value).some(key => !allowed.includes(key))) invalid(field || "profileDetails");
  return value;
}
function time(value, field) {
  const result = digits(text(value, field, 5));
  if (result && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(result)) invalid(field);
  return result;
}
function year(value, field) {
  const result = digits(text(value, field, 4));
  if (result && (!/^\d{4}$/.test(result) || Number(result) < 1900 || Number(result) > 2100)) invalid(field);
  return result;
}
function normalizeRow(kind, input, index, strict = true) {
  const config = rowConfigs[kind], path = `${kind}.${index}`;
  if (strict) checkedObject(input, config.keys, path);
  else if (!isRecord(input)) invalid(path);
  const row = { id: rowId(input.id, `${path}.id`) };
  const optional = key => input[key] === undefined ? "" : input[key];
  const value = (key, max = 120, required = false) => text(optional(key), `${path}.${key}`, max, required);
  if (kind === "educationHistory") {
    for (const key of ["qualification", "specialization", "institution", "city"]) row[key] = value(key, 120, key === "qualification");
    row.year = year(optional("year"), `${path}.year`);
  } else if (kind === "addresses") {
    row.purpose = choice(input.purpose, addressPurposes, `${path}.purpose`);
    for (const key of ["line1", "locality", "city", "district", "state", "country"]) row[key] = value(key, ["line1", "locality"].includes(key) ? 200 : 120, key === "city");
    row.pin = digits(value("pin", 20));
    if (["india", "in", "ind", "भारत", "इंडिया"].includes(row.country.toLocaleLowerCase()) && row.pin && !/^\d{6}$/.test(row.pin)) invalid(`${path}.pin`);
  } else {
    row.relation = choice(input.relation, relativeRelations, `${path}.relation`);
    row.salutation = choice(optional("salutation"), relativeSalutations, `${path}.salutation`);
    row.livingStatus = choice(optional("livingStatus"), relativeLivingStatuses, `${path}.livingStatus`);
    for (const key of ["relationDetails", "name", "nameHi", "spouseName", "spouseNameHi", "occupation", "organization", "city", "originNote"]) {
      row[key] = value(key, key === "originNote" ? 300 : 120, key === "name" || (key === "relationDetails" && row.relation === "other"));
    }
  }
  return row;
}
function normalizeRows(kind, input, strict = true) {
  const { max } = rowConfigs[kind];
  if (!Array.isArray(input) || (strict && input.length > max)) invalid(kind);
  const rows = [], ids = new Set();
  for (const [index, item] of input.slice(0, max).entries()) {
    try {
      const row = normalizeRow(kind, item, index, strict);
      if (ids.has(row.id)) invalid(`${kind}.${index}.id`);
      ids.add(row.id); rows.push(row);
    } catch (error) { if (strict) throw error; }
  }
  return rows;
}
function attempt(work, fallback = "") { try { return work(); } catch { return fallback; } }

/** Safe display/read projection. Invalid legacy values are blanked, invalid rows omitted. */
export function safeProfileDetails(profile = {}) {
  const result = emptyProfileDetails();
  if (!isRecord(profile)) return result;
  for (const key of ["nameHi", "fatherHi", "motherHi"]) if (Object.hasOwn(profile, key)) result[key] = attempt(() => text(profile[key], key));
  if (isRecord(profile.birthDetails)) {
    const birth = profile.birthDetails;
    result.birthDetails.timeStatus = birthTimeStatuses.includes(birth.timeStatus) ? birth.timeStatus : "";
    result.birthDetails.place = attempt(() => text(birth.place ?? "", "birthDetails.place"));
    if (["known", "approximate"].includes(result.birthDetails.timeStatus)) {
      result.birthDetails.time = attempt(() => time(birth.time ?? "", "birthDetails.time"));
      if (!result.birthDetails.time) result.birthDetails.timeStatus = "unknown";
    }
  }
  if (isRecord(profile.communityDetails)) {
    const community = profile.communityDetails;
    result.communityDetails.sect = communitySects.includes(community.sect) ? community.sect : "";
    result.communityDetails.gotra = attempt(() => text(community.gotra ?? "", "communityDetails.gotra"));
    if (result.communityDetails.sect === "other") result.communityDetails.sectOther = attempt(() => text(community.sectOther ?? "", "communityDetails.sectOther"));
  }
  for (const kind of Object.keys(rowConfigs)) if (Array.isArray(profile[kind])) result[kind] = normalizeRows(kind, profile[kind], false);
  return result;
}
export function profileDetailsInput(profile) {
  if (!isRecord(profile)) return {};
  return Object.fromEntries(PROFILE_DETAIL_KEYS.filter(key => Object.hasOwn(profile, key) && profile[key] !== undefined).map(key => [key, profile[key]]));
}

/** Strict leaf validation preserving exactly which fields were supplied in a partial update. */
export function profileDetailsPatch(input = {}) {
  checkedObject(input, PROFILE_DETAIL_KEYS, "profileDetails");
  const result = {};
  for (const key of ["nameHi", "fatherHi", "motherHi"]) if (input[key] !== undefined) result[key] = text(input[key], key);
  for (const key of ["birthDetails", "communityDetails"]) if (input[key] !== undefined) {
    const keys = key === "birthDetails" ? ["timeStatus", "time", "place"] : ["sect", "sectOther", "gotra"];
    const data = checkedObject(input[key], keys, key), normalized = {};
    for (const field of keys) if (data[field] !== undefined) {
      const path = `${key}.${field}`;
      normalized[field] = field === "timeStatus" ? choice(data[field], birthTimeStatuses, path) : field === "sect" ? choice(data[field], communitySects, path) : field === "time" ? time(data[field], path) : text(data[field], path);
    }
    result[key] = normalized;
  }
  for (const kind of Object.keys(rowConfigs)) if (input[kind] !== undefined) result[kind] = normalizeRows(kind, input[kind]);
  return result;
}

/** Nested omission preserves prior values; a supplied array replaces that list, including []. */
export function normalizeProfileDetails(input = {}, previous = {}) {
  const patch = profileDetailsPatch(input), result = safeProfileDetails(previous);
  for (const key of PROFILE_DETAIL_KEYS) if (patch[key] !== undefined) {
    result[key] = ["birthDetails", "communityDetails"].includes(key) ? { ...result[key], ...patch[key] } : patch[key];
  }
  if (["known", "approximate"].includes(result.birthDetails.timeStatus)) {
    if (!result.birthDetails.time) invalid("birthDetails.time");
  } else result.birthDetails.time = "";
  if (result.communityDetails.sect !== "other") result.communityDetails.sectOther = "";
  return result;
}
export function validateProfileDetails(input = {}, previous = {}) {
  try { normalizeProfileDetails(input, previous); return { valid: true, errors: [] }; }
  catch (error) { return { valid: false, errors: error.fields ?? ["profileDetails"] }; }
}
/** Alternate spellings are supplied by a member; these helpers never transliterate a name. */
export function displayProfileName(profile, lang) {
  const alternate = lang === "hi" ? attempt(() => text(profile?.nameHi ?? "", "nameHi")) : "";
  return alternate || displayText(profile?.name ?? "", lang);
}
export function displayParentName(profile, parent, lang) {
  if (!["father", "mother"].includes(parent)) return "";
  const alternate = lang === "hi" ? attempt(() => text(profile?.[`${parent}Hi`] ?? "", `${parent}Hi`)) : "";
  return alternate || displayText(profile?.[parent] ?? "", lang);
}
