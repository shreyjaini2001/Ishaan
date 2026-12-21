import test from "node:test";
import assert from "node:assert/strict";
import { createGalleryPhoto, normalizePhotoGallery, normalizePhotoCaption, validatePhotoGallery, galleryProfileFields, moveGalleryPhoto } from "../src/gallery.mjs";
import { fictionalPhoto } from "../server/test-fixtures/media.mjs";

const uri = color => `data:image/png;base64,${fictionalPhoto(color).toString("base64")}`;
const photo = (color, category = "personal") => createGalleryPhoto(uri(color), category);

test("legacy personal photos retain stable local IDs and family gallery entries never enter portrait photos", () => {
  const legacy = { photos: [uri(20), uri(40)] };
  assert.deepEqual(normalizePhotoGallery(legacy), normalizePhotoGallery(legacy));
  assert.ok(normalizePhotoGallery(legacy).every(item => item.category === "personal" && item.caption === ""));
  const family = photo(60, "family"), personal = photo(80);
  const fields = galleryProfileFields([family, personal]);
  assert.deepEqual(fields.photos, [personal.uri]);
  assert.deepEqual(fields.photoGallery, [family, personal]);
  assert.deepEqual(galleryProfileFields([family]).photos, []);
  assert.deepEqual(normalizePhotoGallery({ photoGallery: [], photos: legacy.photos }), []);
});

test("gallery edits move only one adjacent photo of the same category and preserve the input", () => {
  const first = photo(20), family1 = photo(40, "family"), second = photo(60), family2 = photo(80, "family"), third = photo(100);
  const original = [first, family1, second, family2, third], snapshot = structuredClone(original);
  assert.deepEqual(moveGalleryPhoto(original, third.id, "earlier").map(item => item.id), [first.id, family1.id, third.id, family2.id, second.id]);
  assert.deepEqual(moveGalleryPhoto(original, family2.id, "earlier").map(item => item.id), [first.id, family2.id, second.id, family1.id, third.id]);
  assert.deepEqual(moveGalleryPhoto(original, first.id, "earlier"), original);
  assert.deepEqual(moveGalleryPhoto(original, family2.id, "later"), original);
  assert.deepEqual(original, snapshot);
});

test("strict galleries reject excessive files, duplicate identities, metadata overrides and executable or external URIs", () => {
  const original = photo(20);
  assert.equal(validatePhotoGallery([original]).valid, true);
  assert.equal(validatePhotoGallery(Array.from({ length: 6 }, (_, index) => photo(index * 25))).valid, false);
  assert.equal(validatePhotoGallery([original, { ...photo(40), id: original.id }]).valid, false);
  assert.equal(validatePhotoGallery([original, { ...original, id: "different-id", category: "family" }]).valid, false);
  assert.equal(validatePhotoGallery([{ ...original, ownerId: "unrelated-account" }]).valid, false);
  for (const bad of ["https://example.invalid/photo.jpg", "file:///private/photo.jpg", "content://private/photo", "blob:https://example.invalid/local", "javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zy8+", "data:image/jpeg;base64," + fictionalPhoto(20).toString("base64")]) {
    assert.throws(() => createGalleryPhoto(bad), error => error.code === "validation");
  }
  const oversized = Buffer.alloc(2 * 1024 * 1024 + 1, 1); oversized.set([255, 216, 255]);
  assert.throws(() => createGalleryPhoto(`data:image/jpeg;base64,${oversized.toString("base64")}`), error => error.code === "validation");
});

test("captions preserve Hindi joiners and normalized text but reject controls, bidi and overlong content", () => {
  assert.equal(normalizePhotoCaption("  परिवार क्‍ष e\u0301  "), "परिवार क्‍ष é");
  assert.equal(normalizePhotoCaption("🙂".repeat(160)).length, 320);
  for (const caption of [null, "a\nb", "a\tb", "a\u202eb", "a\ud800b", "x".repeat(161)]) assert.throws(() => normalizePhotoCaption(caption), error => error.code === "validation");
  const original = photo(20);
  const safe = normalizePhotoGallery({ photoGallery: [{ ...original, caption: "invalid\u202e" }, photo(40, "family"), { ...photo(60), uri: "https://example.invalid/photo.png" }] });
  assert.equal(safe.length, 1);
  assert.equal(safe[0].category, "family");
});
