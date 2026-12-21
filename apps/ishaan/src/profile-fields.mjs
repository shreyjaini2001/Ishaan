/** Profile input helpers shared by web, native forms and the API. No account permissions live here. */
import { normalizeProfileExtras, profileExtrasInput, validateProfileExtras } from "./profile-extras.mjs";
import { normalizeProfileDetails, profileDetailsInput, validateProfileDetails } from "./profile-details.mjs";
export const siblingCountKeys = [
  "brothersMarried",
  "brothersUnmarried",
  "sistersMarried",
  "sistersUnmarried",
];
export const contactRelations = [
  "self",
  "father",
  "mother",
  "brother",
  "sister",
  "mama",
  "mami",
  "mausi",
  "mausa",
  "chacha",
  "chachi",
  "bua",
  "fufa",
  "dadaji",
  "dadiji",
  "nanaji",
  "naniji",
  "relative",
  "friend",
];
export const childrenStatuses = ["", "none", "yes", "unknown", "notDisclosed"];
export const asciiDigits = (value) =>
  String(value ?? "").replace(/[०-९]/g, (digit) =>
    String(digit.charCodeAt(0) - 0x0966),
  );
const text = (value) => String(value ?? "").trim();
const empty = (value) =>
  value === null || value === undefined || text(value) === "";
export function optionalCount(value) {
  if (empty(value)) return null;
  const normalized = asciiDigits(value).trim();
  return /^\d+$/.test(normalized) ? Number(normalized) : NaN;
}
export function feetInchesToCm(feet, inches = "") {
  if (empty(feet) && empty(inches)) return null;
  const f = Number(asciiDigits(feet)),
    i = empty(inches) ? 0 : Number(asciiDigits(inches));
  if (
    empty(feet) ||
    !/^\d+$/.test(asciiDigits(feet).trim()) ||
    !Number.isInteger(f) ||
    f < 0 ||
    f > 8 ||
    !Number.isFinite(i) ||
    i < 0 ||
    i >= 12
  )
    return NaN;
  return Math.round((f * 12 + i) * 2.54 * 100) / 100;
}
export function cmToFeetInches(cm) {
  if (
    empty(cm) ||
    !Number.isFinite(Number(asciiDigits(cm))) ||
    Number(asciiDigits(cm)) <= 0
  )
    return { feet: "", inches: "" };
  const totalTenths = Math.round((Number(asciiDigits(cm)) / 2.54) * 10);
  return {
    feet: String(Math.floor(totalTenths / 120)),
    inches: String((totalTenths % 120) / 10),
  };
}
export function validPublishedPhone(value) {
  const phone = asciiDigits(value).trim();
  return (
    /^\+[\d ()-]+$/.test(phone) &&
    /^\+[1-9]\d{9,14}$/.test(phone.replace(/[ ()-]/g, "")) &&
    phone.length <= 24
  );
}
export function validateAdditionalProfileFields(
  draft,
  { requireContact = true } = {},
) {
  const errors = [...validateProfileExtras(profileExtrasInput(draft)).errors, ...validateProfileDetails(profileDetailsInput(draft)).errors];
  if (text(draft.workCity).length > 120) errors.push("workCity");
  const summary = draft.siblingSummary ?? {};
  for (const key of siblingCountKeys) {
    const count = optionalCount(summary[key]);
    if (
      count !== null &&
      (!Number.isSafeInteger(count) || count < 0 || count > 99)
    )
      errors.push(key);
  }
  if (["divorced", "widowed"].includes(draft.marital)) {
    const children = draft.children ?? {};
    if (!childrenStatuses.includes(children.status ?? ""))
      errors.push("childrenStatus");
    if (children.status === "yes") {
      const count = optionalCount(children.count);
      if (
        count !== null &&
        (!Number.isSafeInteger(count) || count < 1 || count > 99)
      )
        errors.push("childrenCount");
      if (text(children.details).length > 500) errors.push("childrenDetails");
    }
  }
  const event = draft.eventId;
  if (
    event &&
    [event.code, event.eventName, event.year].some((value) => !empty(value))
  ) {
    if (!text(event.code) || text(event.code).length > 80)
      errors.push("eventCode");
    if (!text(event.eventName) || text(event.eventName).length > 160)
      errors.push("eventName");
    if (
      !/^\d{4}$/.test(asciiDigits(event.year)) ||
      Number(asciiDigits(event.year)) < 1900 ||
      Number(asciiDigits(event.year)) > 2100
    )
      errors.push("eventYear");
  }
  if (!Array.isArray(draft.contacts)) {
    if (requireContact || draft.contacts != null)
      errors.push("publishedContacts");
    return [...new Set(errors)];
  }
  if (
    (requireContact && draft.contacts.length === 0) ||
    draft.contacts.length > 10
  )
    errors.push("publishedContacts");
  for (const contact of draft.contacts) {
    if (!contact || typeof contact !== "object") {
      errors.push("publishedContacts");
      continue;
    }
    if (!text(contact.name) || text(contact.name).length > 120)
      errors.push("contactName");
    if (!validPublishedPhone(contact.phone)) errors.push("contactPhone");
    if (!contactRelations.includes(contact.relation))
      errors.push("contactRelation");
    if (
      contact.relation === "relative" &&
      (!text(contact.relationDetails) ||
        text(contact.relationDetails).length > 120)
    )
      errors.push("contactRelationDetails");
    if (contact.whatsapp !== undefined && typeof contact.whatsapp !== "boolean")
      errors.push("whatsappAvailable");
    if (
      contact.preferred !== undefined &&
      typeof contact.preferred !== "boolean"
    )
      errors.push("preferredContact");
  }
  if (
    draft.contacts.length > 0 &&
    draft.contacts.filter((contact) => contact?.preferred === true).length !== 1
  )
    errors.push("preferredContact");
  return [...new Set(errors)];
}
/** Normalize only after validateAdditionalProfileFields returns no errors (or for trusted seed data). */
export function normalizeAdditionalProfileFields(draft) {
  const previousMarriage = ["divorced", "widowed"].includes(draft.marital),
    children = draft.children ?? {},
    event = draft.eventId;
  return {
    ...normalizeProfileExtras(profileExtrasInput(draft)),
    ...normalizeProfileDetails(profileDetailsInput(draft)),
    workCity: text(draft.workCity),
    siblingSummary: Object.fromEntries(
      siblingCountKeys.map((key) => [
        key,
        optionalCount(draft.siblingSummary?.[key]),
      ]),
    ),
    children: previousMarriage
      ? {
          status: children.status ?? "",
          count:
            children.status === "none"
              ? 0
              : children.status === "yes"
                ? optionalCount(children.count)
                : null,
          details: children.status === "yes" ? text(children.details) : "",
        }
      : null,
    eventId:
      event &&
      [event.code, event.eventName, event.year].some((value) => !empty(value))
        ? {
            code: text(event.code),
            eventName: text(event.eventName),
            year: asciiDigits(event.year).trim(),
          }
        : null,
    // A published contact never creates an approved representative or a recipient account.
    contacts: (draft.contacts ?? []).map((contact) => ({
      name: text(contact.name),
      relation: contact.relation,
      phone: asciiDigits(contact.phone).trim(),
      whatsapp: contact.whatsapp === true,
      preferred: contact.preferred === true,
      ...(contact.relation === "relative"
        ? { relationDetails: text(contact.relationDetails) }
        : {}),
    })),
  };
}
