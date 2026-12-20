import test from "node:test";
import assert from "node:assert/strict";
import { PHOTO_MAX_BYTES, MAX_PROFILE_PHOTOS, decodedBase64Length, photoDataUrl } from "../src/media-limits.mjs";
const jpeg = (size) => { const bytes = Buffer.alloc(size); bytes.set([255, 216, 255]); return bytes.toString("base64"); };
test("photo cap measures actual bytes, permits exactly 2 MiB, rejects one byte over", () => {
  const data = jpeg(PHOTO_MAX_BYTES);
  assert.equal(decodedBase64Length(data), PHOTO_MAX_BYTES);
  assert.ok(photoDataUrl(data).startsWith("data:image/jpeg;base64,"));
  assert.throws(() => photoDataUrl(jpeg(PHOTO_MAX_BYTES + 1)), { code: "photoTooLarge" });
  assert.equal(MAX_PROFILE_PHOTOS, 5);
});
test("photo MIME follows image signature and errors distinguish unreadable and unsupported uploads", () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString("base64");
  assert.equal(photoDataUrl(png), `data:image/png;base64,${png}`);
  for (const data of ["", null, undefined]) assert.throws(() => photoDataUrl(data), { code: "photoReadFailed" });
  for (const data of ["%%%%", "AA=A", "a", Buffer.from("<svg/>").toString("base64"), Buffer.from("GIF89a").toString("base64")]) assert.throws(() => photoDataUrl(data), { code: "photoInvalid" });
  for (const size of [3, 4, 5, 6]) assert.equal(decodedBase64Length(jpeg(size)), size);
});
