/** Optional profile details. External links are validated, never fetched or verified. */
export const PROFILE_EXTRA_KEYS = ["socialLinks", "parentWork", "familyBusiness"];
export const socialPlatforms = ["linkedin", "instagram", "facebook"];
export const parentWorkTypes = ["", "employed", "business", "retired", "homemaker", "notWorking", "other", "unknown"];
export const familyBusinessStatuses = ["", "yes", "no", "unknown"];

export function emptyProfileExtras() {
  return {
    socialLinks: { linkedin: "", instagram: "", facebook: "" },
    parentWork: { father: { type: "", role: "", organization: "" }, mother: { type: "", role: "", organization: "" } },
    familyBusiness: { status: "", name: "", details: "" },
  };
}
function invalid(fields) {
  const error = new Error("validation");
  error.code = "validation";
  error.fields = [...new Set(Array.isArray(fields) ? fields : [fields])];
  throw error;
}
const isRecord = value => !!value && typeof value === "object" && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const instagramReserved = new Set([
  "accounts", "api", "about", "ads", "business", "challenge", "content", "create", "developer", "developers", "direct", "download", "emails", "explore", "feed", "graphql", "help", "legal", "login", "logout", "oauth", "oauth2", "p", "press", "privacy", "redirect", "redirector", "reel", "reels", "register", "settings", "share", "sharing", "shop", "signup", "stories", "terms", "tv", "web",
]);
const facebookReserved = new Set([
  "about", "ads", "ajax", "api", "bookmarks", "business", "checkpoint", "connect", "content", "cookie", "developers", "dialog", "events", "feed", "feeds", "flx", "friends", "fundraisers", "gaming", "groups", "hashtag", "help", "home", "legal", "live", "login", "logout", "marketplace", "memories", "messages", "notes", "notifications", "oauth", "oauth2", "pages", "people", "photo", "photos", "plugins", "policies", "posts", "privacy", "profile.php", "recover", "redirect", "redirector", "reel", "reels", "reg", "register", "safety", "saved", "search", "security", "settings", "share", "sharer", "sharing", "signup", "stories", "terms", "video", "videos", "watch", "l.php", "permalink.php", "story.php",
]);

export function normalizeSocialLink(platform, value = "") {
  const field = `socialLinks.${platform}`;
  if (!socialPlatforms.includes(platform) || typeof value !== "string" || value.length > 2048) invalid(field);
  // Reject before URL parsing: WHATWG parsers can otherwise discard control
  // characters, repair backslashes/dot segments and erase an explicit :443.
  if (/[\p{Cc}\p{Cf}\p{Cs}\\]/u.test(value)) invalid(field);
  const source = value.trim();
  if (!source) return "";
  if (/\s/u.test(source) || /%(?![0-9a-f]{2})/i.test(source)) invalid(field);
  const parts = source.match(/^https:\/\/([^/?#]+)([^?#]*)(?:\?[^#]*)?(?:#.*)?$/i);
  if (!parts) invalid(field);
  const hosts = platform === "facebook" ? ["facebook.com", "www.facebook.com", "m.facebook.com"] : [`${platform}.com`, `www.${platform}.com`];
  if (!hosts.includes(parts[1].toLowerCase()) || parts[2].includes("%")) invalid(field);
  let url;
  try { url = new URL(source); } catch { invalid(field); }
  if (url.protocol !== "https:" || !hosts.includes(url.hostname) || url.username || url.password || url.port) invalid(field);
  // Tracking values never survive canonicalization, but malformed encodings or
  // encoded control characters must still not be accepted as a profile link.
  for (const value of [url.search, url.hash]) {
    let decoded;
    try { decoded = decodeURIComponent(value); } catch { invalid(field); }
    if (/[\p{Cc}\p{Cf}\p{Cs}\\]/u.test(decoded)) invalid(field);
  }
  const path = parts[2];
  if (platform === "linkedin") {
    const profile = path.match(/^\/in\/([A-Za-z0-9][A-Za-z0-9_-]{0,99})\/?$/);
    if (!profile) invalid(field);
    return `https://www.linkedin.com/in/${profile[1]}`;
  }
  if (platform === "instagram") {
    const profile = path.match(/^\/([A-Za-z0-9_][A-Za-z0-9._]{0,29})\/?$/);
    if (!profile || profile[1].endsWith(".") || profile[1].includes("..") || instagramReserved.has(profile[1].toLowerCase())) invalid(field);
    return `https://www.instagram.com/${profile[1]}`;
  }
  if (path === "/profile.php") {
    const ids = url.searchParams.getAll("id");
    if (ids.length !== 1 || !/^[0-9]{1,30}$/.test(ids[0])) invalid(field);
    return `https://www.facebook.com/profile.php?id=${ids[0]}`;
  }
  const profile = path.match(/^\/([A-Za-z0-9][A-Za-z0-9._-]{0,99})\/?$/);
  const lower = profile?.[1].toLowerCase();
  if (!profile || profile[1].endsWith(".") || profile[1].includes("..") || facebookReserved.has(lower) || facebookReserved.has(lower.replace(/\.php$/, ""))) invalid(field);
  return `https://www.facebook.com/${profile[1]}`;
}

function detailText(value, field, max, multiline = false) {
  if (typeof value !== "string" || value.length > max * 4) invalid(field);
  const normalized = value.normalize("NFC").replace(/\r\n?/g, "\n");
  const checked = multiline ? normalized.replace(/\n/g, "") : normalized;
  if (/[\p{Cc}\p{Cs}]/u.test(checked) || /\p{Cf}/u.test(checked.replace(/[\u200c\u200d]/g, "")) || [...normalized].length > max) invalid(field);
  return normalized.trim();
}
function attempt(work, fallback = "") {
  try { return work(); } catch { return fallback; }
}

/** Safe public projection: invalid legacy values are blanked independently. */
export function safeProfileExtras(profile = {}) {
  const result = emptyProfileExtras();
  if (!isRecord(profile)) return result;
  if (isRecord(profile.socialLinks)) for (const platform of socialPlatforms) {
    if (Object.hasOwn(profile.socialLinks, platform)) result.socialLinks[platform] = attempt(() => normalizeSocialLink(platform, profile.socialLinks[platform]));
  }
  if (isRecord(profile.parentWork)) for (const parent of ["father", "mother"]) {
    const work = profile.parentWork[parent];
    if (!isRecord(work)) continue;
    result.parentWork[parent].type = parentWorkTypes.includes(work.type) ? work.type : "";
    for (const field of ["role", "organization"]) if (Object.hasOwn(work, field)) result.parentWork[parent][field] = attempt(() => detailText(work[field], `parentWork.${parent}.${field}`, 120));
  }
  if (isRecord(profile.familyBusiness)) {
    const business = profile.familyBusiness;
    result.familyBusiness.status = familyBusinessStatuses.includes(business.status) ? business.status : "";
    if (result.familyBusiness.status === "yes") {
      if (Object.hasOwn(business, "name")) result.familyBusiness.name = attempt(() => detailText(business.name, "familyBusiness.name", 120));
      if (Object.hasOwn(business, "details")) result.familyBusiness.details = attempt(() => detailText(business.details, "familyBusiness.details", 500, true));
    }
  }
  return result;
}

/** Pick only optional-detail fields from a whole form/profile. */
export function profileExtrasInput(profile) {
  if (!isRecord(profile)) return {};
  return Object.fromEntries(PROFILE_EXTRA_KEYS.filter(key => Object.hasOwn(profile, key)).map(key => [key, profile[key]]));
}
function checkedObject(value, allowed, path, errors) {
  if (value === undefined) return {};
  if (!isRecord(value)) { errors.push(path); return {}; }
  for (const key of Object.keys(value)) if (!allowed.includes(key)) errors.push(path ? `${path}.${key}` : key);
  return value;
}

/** Strict writes; omission preserves a previous value, and explicit "" clears it. */
export function normalizeProfileExtras(input = {}, previous = {}) {
  const errors = [], result = safeProfileExtras(previous);
  input = checkedObject(input, PROFILE_EXTRA_KEYS, "", errors);
  const capture = work => { try { work(); } catch (error) { errors.push(...(error.fields ?? ["profileExtras"])); } };
  const social = checkedObject(input.socialLinks, socialPlatforms, "socialLinks", errors);
  for (const platform of socialPlatforms) if (Object.hasOwn(social, platform) && social[platform] !== undefined) capture(() => { result.socialLinks[platform] = normalizeSocialLink(platform, social[platform]); });
  const parents = checkedObject(input.parentWork, ["father", "mother"], "parentWork", errors);
  for (const parent of ["father", "mother"]) {
    const work = checkedObject(parents[parent], ["type", "role", "organization"], `parentWork.${parent}`, errors);
    for (const field of ["type", "role", "organization"]) if (Object.hasOwn(work, field) && work[field] !== undefined) capture(() => {
      if (field === "type") {
        if (!parentWorkTypes.includes(work.type)) invalid(`parentWork.${parent}.type`);
        result.parentWork[parent].type = work.type;
      } else result.parentWork[parent][field] = detailText(work[field], `parentWork.${parent}.${field}`, 120);
    });
  }
  const business = checkedObject(input.familyBusiness, ["status", "name", "details"], "familyBusiness", errors);
  for (const field of ["status", "name", "details"]) if (Object.hasOwn(business, field) && business[field] !== undefined) capture(() => {
    if (field === "status") {
      if (!familyBusinessStatuses.includes(business.status)) invalid("familyBusiness.status");
      result.familyBusiness.status = business.status;
    } else result.familyBusiness[field] = detailText(business[field], `familyBusiness.${field}`, field === "details" ? 500 : 120, field === "details");
  });
  if (result.familyBusiness.status !== "yes") { result.familyBusiness.name = ""; result.familyBusiness.details = ""; }
  if (errors.length) invalid(errors.map(field => field || "profileExtras"));
  return result;
}
export function validateProfileExtras(input = {}, previous = {}) {
  try { normalizeProfileExtras(input, previous); return { valid: true, errors: [] }; }
  catch (error) { return { valid: false, errors: error.fields ?? ["profileExtras"] }; }
}
