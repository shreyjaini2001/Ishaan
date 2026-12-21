import { MAX_PROFILE_PHOTOS, photoDataUrl } from "./media-limits.mjs";

export const PHOTO_CATEGORIES = ["personal", "family"];
let gallerySequence = 0;
const record = value => !!value && typeof value === "object" && !Array.isArray(value);
const failure = fields => Object.assign(new Error("validation"), { code: "validation", fields: Array.isArray(fields) ? fields : [fields] });

export function normalizePhotoCaption(value = "") {
  if (typeof value !== "string" || value.length > 640) throw failure("caption");
  const caption = value.normalize("NFC");
  if (/[\p{Cc}\p{Cs}]/u.test(caption) || /\p{Cf}/u.test(caption.replace(/[\u200c\u200d]/g, "")) || [...caption].length > 160) throw failure("caption");
  return caption.trim();
}
function photoUri(uri) {
  if (typeof uri !== "string") throw failure("uri");
  const match = uri.match(/^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]*={0,2})$/);
  if (!match) throw failure("uri");
  try {
    const normalized = photoDataUrl(match[2]);
    if (!normalized.startsWith(`data:${match[1]};base64,`)) throw failure("uri");
    return normalized;
  } catch { throw failure("uri"); }
}
function normalizedRecord(value) {
  if (!record(value)) throw failure("photoGallery");
  if (typeof value.id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(value.id)) throw failure("id");
  if (!PHOTO_CATEGORIES.includes(value.category)) throw failure("category");
  return { id: value.id, uri: photoUri(value.uri), category: value.category, caption: normalizePhotoCaption(value.caption) };
}

export function createGalleryPhoto(uri, category = "personal") {
  // Local display identity only. This is not a credential or an authorization ID.
  return normalizedRecord({ id: `gallery_${Date.now().toString(36)}_${(++gallerySequence).toString(36)}_${Math.random().toString(36).slice(2)}`, uri, category, caption: "" });
}
export function validatePhotoGallery(gallery) {
  const errors = [];
  if (!Array.isArray(gallery)) return { valid: false, errors: ["photoGallery"] };
  if (gallery.length > MAX_PROFILE_PHOTOS) errors.push("photoGallery");
  const ids = new Set(), uris = new Set();
  gallery.forEach((value, index) => {
    if (record(value)) for (const key of Object.keys(value)) if (!["id", "uri", "category", "caption"].includes(key)) errors.push(`photoGallery.${index}.${key}`);
    try {
      const photo = normalizedRecord(value);
      if (ids.has(photo.id)) errors.push(`photoGallery.${index}.id`);
      if (uris.has(photo.uri)) errors.push(`photoGallery.${index}.uri`);
      ids.add(photo.id); uris.add(photo.uri);
    } catch (error) {
      errors.push(...(error.fields ?? ["photoGallery"]).map(field => field === "photoGallery" ? `photoGallery.${index}` : `photoGallery.${index}.${field}`));
    }
  });
  return { valid: errors.length === 0, errors: [...new Set(errors)] };
}

/** Tolerant read: drop invalid saved records, never use family photos as portraits. */
export function normalizePhotoGallery(profile) {
  if (!record(profile)) return [];
  const source = Object.hasOwn(profile, "photoGallery")
    ? profile.photoGallery
    : Array.isArray(profile.photos) ? profile.photos.map((uri, index) => ({ id: `legacy_photo_${index}`, uri, category: "personal", caption: "" })) : [];
  if (!Array.isArray(source)) return [];
  const result = [], ids = new Set(), uris = new Set();
  for (const item of source.slice(0, 100)) {
    try {
      const photo = normalizedRecord(item);
      if (ids.has(photo.id) || uris.has(photo.uri)) continue;
      ids.add(photo.id); uris.add(photo.uri); result.push(photo);
      if (result.length === MAX_PROFILE_PHOTOS) break;
    } catch { /* Invalid persisted media is not rendered. */ }
  }
  return result;
}
/** Strict write projection; photo strings remain personal-only for older cards. */
export function galleryProfileFields(gallery) {
  const { valid, errors } = validatePhotoGallery(gallery);
  if (!valid) throw failure(errors);
  const photoGallery = gallery.map(normalizedRecord);
  return { photoGallery, photos: photoGallery.filter(photo => photo.category === "personal").map(photo => photo.uri) };
}
export function moveGalleryPhoto(gallery, id, direction) {
  const result = galleryProfileFields(gallery).photoGallery;
  if (!["earlier", "later"].includes(direction)) throw failure("direction");
  const index = result.findIndex(photo => photo.id === id);
  if (index < 0) throw failure("id");
  const siblings = result.map((photo, position) => photo.category === result[index].category ? position : -1).filter(position => position >= 0);
  const at = siblings.indexOf(index), target = siblings[at + (direction === "earlier" ? -1 : 1)];
  if (target !== undefined) [result[index], result[target]] = [result[target], result[index]];
  return result;
}
