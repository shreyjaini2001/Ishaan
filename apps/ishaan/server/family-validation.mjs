import { fail, object, oneOf, text } from "./validation.mjs";

export const FAMILY_RELATIONS = ["mother", "father", "parent", "sibling", "spouse", "friend", "extended"];
export const PARENT_RELATIONS = ["mother", "father", "parent"];
export const PARENT_KINDS = ["unknown", "biological", "adoptive", "step"];
export const LIFE_STATUSES = ["living", "deceased", "unknown"];

export const familyId = (value, field) => text(value, field, { required: true, max: 80 });
function label(value, field, required = false, max = 100) {
  const result = text(value, field, { required, max }).normalize("NFC");
  if (/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(result)) fail(400, "validation", [field]);
  return result;
}
export function familyPagination(query) {
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  const offset = query.offset === undefined ? 0 : Number(query.offset);
  if (!Number.isInteger(limit) || limit < 1 || limit > 30 || !Number.isInteger(offset) || offset < 0 || offset > 100000) fail(400, "validation", ["pagination"]);
  return { limit, offset };
}
export function peopleQuery(query) {
  object(query, ["q", "candidateId", "limit", "offset"]);
  return { ...familyPagination(query), q: label(query.q, "q", false, 100), candidateId: query.candidateId === undefined ? "" : familyId(query.candidateId, "candidateId") };
}
export function personInput(input, patch = false) {
  object(input, patch ? ["name", "city", "lifeStatus", "action"] : ["originCandidateId", "name", "city", "lifeStatus"]);
  if (patch && input.action !== undefined) {
    object(input, ["action"]);
    return { action: oneOf(input.action, ["withdraw"], "action") };
  }
  if (patch && !Object.keys(input).length) fail(400, "validation");
  const result = {};
  if (!patch) result.originCandidateId = familyId(input.originCandidateId, "originCandidateId");
  if (!patch || input.name !== undefined) result.name = label(input.name, "name", true);
  if (!patch || input.city !== undefined) result.city = label(input.city, "city");
  if (!patch || input.lifeStatus !== undefined) result.lifeStatus = oneOf(input.lifeStatus, LIFE_STATUSES, "lifeStatus");
  return result;
}
export function relationshipInput(input) {
  object(input, ["originCandidateId", "fromPersonId", "toPersonId", "relation", "parentKind", "detail"]);
  const relation = oneOf(input.relation, FAMILY_RELATIONS, "relation");
  const parentKind = oneOf(input.parentKind ?? "unknown", PARENT_KINDS, "parentKind");
  if (!PARENT_RELATIONS.includes(relation) && parentKind !== "unknown") fail(400, "validation", ["parentKind"]);
  const detail = label(input.detail, "detail", relation === "extended", 200);
  return {
    originCandidateId: familyId(input.originCandidateId, "originCandidateId"),
    fromPersonId: familyId(input.fromPersonId, "fromPersonId"),
    toPersonId: familyId(input.toPersonId, "toPersonId"), relation, parentKind, detail,
  };
}
export function pathQuery(query) {
  object(query, ["from", "to", "includeReported", "includeSocial"]);
  for (const key of ["includeReported", "includeSocial"]) if (query[key] !== undefined && !["true", "false"].includes(query[key])) fail(400, "validation", [key]);
  return { from: familyId(query.from, "from"), to: familyId(query.to, "to"), includeReported: query.includeReported === "true", includeSocial: query.includeSocial === "true" };
}
