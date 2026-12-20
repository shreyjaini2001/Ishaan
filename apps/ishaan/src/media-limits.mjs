export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const BIODATA_MAX_BYTES = 5 * 1024 * 1024;
export const MAX_PROFILE_PHOTOS = 5;
const failure = (code) => Object.assign(new Error(code), { code });

/** The encoded length includes base64 overhead; limits apply to decoded bytes. */
export function decodedBase64Length(data) {
  return data.length * 3 / 4 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
}
/** Client preflight only. The API separately decodes and normalizes image pixels. */
export function photoDataUrl(data) {
  if (typeof data !== "string" || !data) throw failure("photoReadFailed");
  if (data.length > 4 * Math.ceil(PHOTO_MAX_BYTES / 3)) throw failure("photoTooLarge");
  if (data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw failure("photoInvalid");
  if (decodedBase64Length(data) > PHOTO_MAX_BYTES) throw failure("photoTooLarge");
  const mime = data.startsWith("/9j/") ? "image/jpeg" : data.startsWith("iVBORw0KGgo") ? "image/png" : "";
  if (!mime) throw failure("photoInvalid");
  return `data:${mime};base64,${data}`;
}
