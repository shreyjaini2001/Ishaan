import sharp from "sharp";
import { fail, object, oneOf } from "./validation.mjs";

import { PHOTO_MAX_BYTES, BIODATA_MAX_BYTES } from "../src/media-limits.mjs";
import { normalizePhotoCaption } from "../src/gallery.mjs";
export const MAX_MEDIA_JSON_BYTES = 4 * Math.ceil(BIODATA_MAX_BYTES / 3) + 1024;

function decode(data, maxBytes) {
  if (typeof data !== "string" || !data.length) fail(400, "invalid_media_data");
  if (data.length > 4 * Math.ceil(maxBytes / 3)) fail(413, "media_too_large");
  if (data.length % 4 !== 0) fail(400, "invalid_media_data");
  const bytes = Buffer.from(data, "base64");
  if (!bytes.length || bytes.toString("base64") !== data) fail(400, "invalid_media_data");
  if (bytes.length > maxBytes) fail(413, "media_too_large");
  return bytes;
}

function biodataBytes(data) {
  const bytes = decode(data, BIODATA_MAX_BYTES);
  if (bytes.toString("latin1", 0, 5) !== "%PDF-") fail(415, "malformed_biodata");
  return bytes;
}

export function biodataPreviewInput(input) {
  object(input, ["data"]);
  return biodataBytes(input.data);
}

export function mediaUploadInput(input) {
  object(input, ["kind", "data", "category", "caption"]);
  const kind = oneOf(input.kind, ["photo", "biodata"], "kind");
  const metadata = mediaMetadata(kind, Object.fromEntries(["category", "caption"].filter(key => Object.hasOwn(input, key)).map(key => [key, input[key]])));
  const bytes = kind === "photo" ? decode(input.data, PHOTO_MAX_BYTES) : biodataBytes(input.data);
  return { kind, bytes, metadata };
}

export function mediaMetadata(kind, input = {}) {
  object(input, ["category", "caption"]);
  oneOf(kind, ["photo", "biodata"], "kind");
  if (kind === "biodata") {
    if (Object.keys(input).length) fail(400, "validation", Object.keys(input));
    return { category: null, caption: "" };
  }
  const category = oneOf(input.category === undefined ? "personal" : input.category, ["personal", "family"], "category");
  let caption;
  try { caption = normalizePhotoCaption(input.caption); } catch { fail(400, "validation", ["caption"]); }
  return { category, caption };
}

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpegSignature = Buffer.from([255, 216, 255]);

/** Normalize photos to a single bounded raster format. Sharp strips source metadata by default. */
export async function cleanProfilePhoto(bytes) {
  const jpeg = bytes.subarray(0, jpegSignature.length).equals(jpegSignature);
  const png = bytes.subarray(0, pngSignature.length).equals(pngSignature);
  if (!jpeg && !png) fail(415, "invalid_photo");
  try {
    const photo = sharp(bytes, { limitInputPixels: 24_000_000, failOn: "warning" });
    const { format, pages } = await photo.metadata();
    if (format === (jpeg ? "jpeg" : "png") && (pages ?? 1) === 1) {
      const normalized = await photo
        .autoOrient()
        .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#fff" })
        .jpeg({ quality: 82 })
        .timeout({ seconds: 4 })
        .toBuffer();
      if (normalized.length <= PHOTO_MAX_BYTES) return normalized;
    }
  } catch {
    // Decoder failures are validation errors. Do not expose the source or decoder diagnostics.
  }
  fail(415, "invalid_photo");
}
