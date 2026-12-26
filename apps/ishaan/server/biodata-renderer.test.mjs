import test from "node:test";
import assert from "node:assert/strict";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";
import { renderBiodata } from "./biodata-renderer.mjs";
import { createInitialState } from "../src/domain.mjs";

const sample = () => ({
  id: "ISH-EXAMPLE", name: "Example Candidate", nameHi: "काल्पनिक जैन", dob: "1998-08-12", gender: "female", marital: "never", height: 165,
  city: "Pune", samaj: "Porwad", education: "B.Arch · Architecture", job: "Architect", work: "employed", company: "Example Studio",
  father: "Example Father", fatherHi: "काल्पनिक पिता", mother: "Example Mother", motherHi: "काल्पनिक माता", branches: { dada: "Sattu", dadi: "Balkhad", nana: "Baraslay", nani: "Nanaji" },
  contacts: [{ name: "Example Mother", relation: "mother", phone: "+91 00000 00002", preferred: true, whatsapp: true }],
});
async function read(bytes) {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, disableFontFace: true, isEvalSupported: false, useWasm: false, verbosity: 0 });
  const document = await task.promise, pages = [];
  try {
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i);
      pages.push({ viewport: page.getViewport({ scale: 1 }), text: await page.getTextContent(), annotations: await page.getAnnotations() });
    }
    return { pages, metadata: await document.getMetadata(), text: pages.flatMap(p => p.text.items.map(item => item.str)).join(" ") };
  } finally { await task.destroy(); }
}

test("renderer produces both A4 designs in English and Hindi with embedded fonts and rounded height", async () => {
  for (const template of ["classic", "modern"]) for (const language of ["en", "hi"]) {
    const bytes = await renderBiodata(sample(), { template, language });
    assert.ok(Buffer.isBuffer(bytes));
    assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
    assert.ok(bytes.length < 5 * 1024 * 1024);
    assert.match(bytes.toString("latin1"), /\/FontFile2/);
    const pdf = await read(bytes);
    assert.ok(pdf.pages.length >= 1 && pdf.pages.length <= 3);
    assert.equal(Math.round(pdf.pages[0].viewport.width), 595);
    assert.equal(Math.round(pdf.pages[0].viewport.height), 842);
    assert.match(pdf.text, /ISH-EXAMPLE/);
    if (language === "en") {
      assert.match(pdf.text, /Example Candidate/);
      assert.match(pdf.text, /5 ft 5 in \(165 cm\)/);
      assert.match(pdf.text, /Example Father/);
    } else {
      // Shaped marks may extract as separate PDF.js items; digits remain unambiguous.
      assert.match(pdf.text, /१६५/);
      assert.match(pdf.text, /५/);
      assert.ok(!pdf.text.includes("Example Candidate"));
      assert.ok(!pdf.text.includes("Example Father"));
    }
    assert.equal(pdf.metadata.info.Title, "Ishaan biodata");
    assert.equal(pdf.metadata.info.Author, "Ishaan");
  }
});

test("Hindi rendering covers every seed and common matra/mark-positioning words", async () => {
  for (const profile of createInitialState().profiles) {
    const bytes = await renderBiodata({ ...profile, about: "मेरे बारे में, है, परंपरा, चचेरे, ममेरे, मौसेरे, फुफेरे, शिक्षा, श्री, क्ष, त्र, ज्ञ।" }, { template: "modern", language: "hi" });
    assert.ok(bytes.length > 1000);
  }
});

test("renderer keeps original name spelling when no member-supplied Hindi alternate exists", async () => {
  const profile = sample();
  delete profile.nameHi; delete profile.fatherHi; delete profile.motherHi;
  const pdf = await read(await renderBiodata(profile, { language: "hi" }));
  assert.match(pdf.text, /Example Candidate/);
  assert.match(pdf.text, /Example Father/);
});

test("renderer only exports allowlisted public fields and validated social profile links", async () => {
  const profile = { ...sample(), accountId: "SECRET-ACCOUNT", email: "SECRET-EMAIL", token: "SECRET-TOKEN", income: "SECRET-INCOME", manglik: "SECRET-MANGLIK", weight: "SECRET-WEIGHT", complexion: "SECRET-COMPLEXION", photoGallery: [{ uri: "http://localhost/SECRET-PHOTO" }], socialLinks: { instagram: "https://www.instagram.com/fictional_example", linkedin: "javascript:SECRET-LINK", facebook: "https://other.example/SECRET-SITE" } };
  const pdf = await read(await renderBiodata(profile));
  assert.ok(!pdf.text.includes("SECRET"));
  const links = pdf.pages.flatMap(p => p.annotations).filter(a => a.subtype === "Link");
  assert.ok(links.length > 0);
  assert.ok(links.every(a => a.url === "https://www.instagram.com/fictional_example"));
  assert.ok(!JSON.stringify(pdf.metadata).includes("C:\\"));
});

test("renderer omits unknown options and carries optional descriptions without inventing family links", async () => {
  const profile = { ...sample(), branches: { dada: "Unknown", dadi: "Unknown", nana: "Unknown", nani: "Unknown" }, height: null, work: "unknown", birthDetails: { timeStatus: "approximate", time: "06:30", place: "Example Birthplace" }, communityDetails: { sect: "digambar", gotra: "Example Gotra" }, parentWork: { father: { type: "retired", role: "Principal", organization: "Example School" } }, familyBusiness: { status: "yes", name: "Example Business", details: "Member-written business details" }, relatives: [{ id: "r1", relation: "mama", name: "Example Uncle", spouseName: "Example Spouse", occupation: "Teacher", originNote: "Member-written origin" }] };
  const pdf = await read(await renderBiodata(profile));
  for (const expected of ["Approximate", "Example Birthplace", "Example Gotra", "Principal", "Example School", "Example Business", "Example Uncle", "Example Spouse", "Member-written origin"]) assert.ok(pdf.text.includes(expected), expected);
  assert.ok(!pdf.text.includes("Unknown"));
  assert.ok(!pdf.text.includes("verified relative"));
});

test("long repeated details flow over A4 pages without drawing text outside the page margins", async () => {
  const profile = { ...sample(), about: "Fictional introduction for line wrapping. ".repeat(40), relatives: Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, relation: "mama", relationDetails: "Mother's elder brother", name: `Fictional relative ${i}`, spouseName: "Fictional spouse", occupation: "Teacher", organization: "Example organisation", city: "Pune", originNote: "A member-provided description, without identity or relationship verification. ".repeat(3) })) };
  const pdf = await read(await renderBiodata(profile, { template: "modern" }));
  assert.ok(pdf.pages.length > 3 && pdf.pages.length < 40);
  assert.match(pdf.text, /Fictional relative 29/);
  for (const { text, viewport } of pdf.pages) for (const item of text.items) {
    if (!item.str?.trim()) continue;
    const [,,,, x, baseline] = item.transform;
    assert.ok(x >= 40, `left edge ${x}`);
    assert.ok(x + item.width <= viewport.width - 40 + 0.5, `right edge ${x + item.width}`);
    assert.ok(baseline >= 24 && baseline <= viewport.height - 24, `baseline ${baseline}`);
  }
});

test("portrait must be a bounded JPEG/PNG buffer; saved remote image fields are never fetched", async () => {
  for (const photo of ["https://example.invalid/photo.png", Buffer.from("not an image"), Buffer.alloc(2 * 1024 * 1024 + 1)]) await assert.rejects(() => renderBiodata(sample(), { photo }), { code: "biodata_photo_invalid" });
  const photo = await sharp({ create: { width: 24, height: 32, channels: 3, background: "#dfc3ae" } }).png().toBuffer();
  const bytes = await renderBiodata(sample(), { photo });
  assert.match(bytes.toString("latin1"), /\/Subtype \/Image/);
});

test("renderer rejects unsupported glyphs, excessive text, and unrecognized options explicitly", async () => {
  await assert.rejects(() => renderBiodata({ ...sample(), name: "Example 🦄" }), { code: "biodata_unsupported_text" });
  await assert.rejects(() => renderBiodata({ ...sample(), about: "a".repeat(2001) }), { code: "biodata_too_long" });
  await assert.rejects(() => renderBiodata(sample(), { template: "../../file" }), { code: "biodata_invalid_options" });
});

test("long legal names expand the masthead, while Hindi birth time and PIN are display-localized", async () => {
  const profile = { ...sample(), name: "W".repeat(120), nameHi: "", birthDetails: { timeStatus: "known", time: "06:30", place: "Pune" }, addresses: [{ id: "a1", purpose: "current", city: "Pune", country: "India", pin: "411001" }] };
  const pdf = await read(await renderBiodata(profile, { template: "modern", language: "hi" }));
  assert.ok(pdf.text.replace(/\s+/g, "").includes("W".repeat(120)));
  assert.match(pdf.text, /०६\s*:\s*३०/);
  assert.match(pdf.text, /४११००१/);
  for (const { text, viewport } of pdf.pages) for (const item of text.items) if (item.str?.trim()) assert.ok(item.transform[4] + item.width <= viewport.width - 40 + 0.5);
});
