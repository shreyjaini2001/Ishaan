/** Server-only PDF generation. Input is a saved public-profile projection, never an account record. */
import PDFDocument from "pdfkit";
import { create as createFont } from "fontkit";
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { displayText, formatHeight, formatNumber, formatPhone } from "../src/display.mjs";
import { safeProfileDetails } from "../src/profile-details.mjs";
import { safeProfileExtras } from "../src/profile-extras.mjs";

const MAX_BYTES = 5 * 1024 * 1024, MAX_PAGES = 40, MAX_TEXT = 100_000;
const A4 = { width: 595.28, height: 841.89 }, MARGIN = 44, BOTTOM = 779;
const FONT_NAMES = ["NotoSans-Regular", "NotoSans-Bold", "NotoSansDevanagari-Regular", "NotoSansDevanagari-Bold"];
let cachedFonts;
function fonts() {
  return cachedFonts ??= Object.fromEntries(FONT_NAMES.map(name => {
    const buffer = readFileSync(fileURLToPath(new URL(`./assets/fonts/${name}.ttf`, import.meta.url)));
    return [name, { buffer, font: createFont(buffer) }];
  }));
}
function fail(code) { throw Object.assign(new Error(code), { code }); }
function clean(value, max = 2000) {
  if (typeof value !== "string" && typeof value !== "number") return "";
  const text = String(value).normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\p{Cc}\p{Cf}]/gu, c => ["\n", "\u200c", "\u200d"].includes(c) ? c : " ").trim();
  if ([...text].length > max) fail("biodata_too_long");
  return /^(?:unknown|अज्ञात)$/iu.test(text) ? "" : text;
}
const copy = {
  brand: ["ishaan", "ईशान"], biodata: ["MATRIMONIAL BIODATA", "वैवाहिक परिचय"],
  basic: ["Personal details", "व्यक्तिगत विवरण"], educationWork: ["Education & work", "शिक्षा और कार्य"],
  family: ["Family & parivaar", "परिवार और परम्परा"], contacts: ["Contact", "संपर्क"],
  introduction: ["A little about me", "मेरे बारे में"], moreEducation: ["Education history", "शिक्षा का विस्तृत विवरण"],
  addresses: ["Addresses", "पते"], relatives: ["Extended family", "परिवार के अन्य सदस्य"],
  social: ["Social profiles", "सोशल प्रोफ़ाइल"], birthCommunity: ["Birth & community", "जन्म और समाज"],
  dob: ["Date of birth", "जन्म तिथि"], gender: ["Gender", "लिंग"], female: ["Female", "महिला"], male: ["Male", "पुरुष"],
  marital: ["Marital status", "वैवाहिक स्थिति"], never: ["Never married", "अविवाहित"], divorced: ["Divorced", "तलाकशुदा"], widowed: ["Widowed", "विधवा / विधुर"],
  height: ["Height", "ऊँचाई"], city: ["Current city", "वर्तमान शहर"], samaj: ["Samaj", "समाज"],
  education: ["Education", "शिक्षा"], work: ["Work category", "कार्य श्रेणी"], job: ["Occupation / role", "व्यवसाय / पद"], company: ["Organization", "संस्था"], workCity: ["Work city", "कार्य का शहर"],
  employed: ["Employed", "नौकरी"], business: ["Business", "व्यवसाय"], freelance: ["Freelance", "स्वतंत्र कार्य"], studying: ["Studying", "अध्ययनरत"], homemaker: ["Homemaker", "गृहस्थी का कार्य"], notWorking: ["Not working", "कार्यरत नहीं"], retired: ["Retired", "सेवानिवृत्त"], other: ["Other", "अन्य"],
  father: ["Father", "पिता"], mother: ["Mother", "माता"], fatherWork: ["Father's occupation", "पिता का व्यवसाय"], motherWork: ["Mother's occupation", "माता का व्यवसाय"],
  dada: ["Father's father's parivaar", "दादाजी का परिवार"], dadi: ["Father's mother's parivaar", "दादीजी का परिवार"], nana: ["Mother's father's parivaar", "नानाजी का परिवार"], nani: ["Mother's mother's parivaar", "नानीजी का परिवार"],
  familyBusiness: ["Family business", "पारिवारिक व्यवसाय"], brothersMarried: ["Married brothers", "विवाहित भाई"], brothersUnmarried: ["Unmarried brothers", "अविवाहित भाई"], sistersMarried: ["Married sisters", "विवाहित बहनें"], sistersUnmarried: ["Unmarried sisters", "अविवाहित बहनें"],
  children: ["Children", "संतान"], none: ["No children", "कोई संतान नहीं"], childrenYes: ["Has children", "संतान है"], count: ["Count", "संख्या"],
  birthPlace: ["Birthplace", "जन्म स्थान"], birthTime: ["Birth time", "जन्म समय"], approximate: ["Approximate", "लगभग"],
  sect: ["Jain tradition", "जैन परंपरा"], digambar: ["Digambar", "दिगंबर"], shwetambar: ["Shwetambar", "श्वेतांबर"], gotra: ["Gotra", "गोत्र"],
  current: ["Current residence", "वर्तमान निवास"], familyHome: ["Family home", "परिवार का घर"], native: ["Native place", "मूल निवास"],
  self: ["Candidate", "उम्मीदवार"], brother: ["Brother", "भाई"], sister: ["Sister", "बहन"], relative: ["Relative", "रिश्तेदार"], friend: ["Family friend", "पारिवारिक मित्र"],
  dadaji: ["Dadaji - father's father", "दादाजी - पिता के पिता"], dadiji: ["Dadiji - father's mother", "दादीजी - पिता की माता"], nanaji: ["Nanaji - mother's father", "नानाजी - माता के पिता"], naniji: ["Naniji - mother's mother", "नानीजी - माता की माता"],
  mama: ["Mama - mother's brother", "मामा - माता के भाई"], mami: ["Mami - mama's wife", "मामी - मामा की पत्नी"], mausi: ["Mausi - mother's sister", "मौसी - माता की बहन"], mausa: ["Mausa - mausi's husband", "मौसा - मौसी के पति"],
  tau: ["Tau - father's elder brother", "ताऊ - पिता के बड़े भाई"], tai: ["Tai - tau's wife", "ताई - ताऊ की पत्नी"], chacha: ["Chacha - father's younger brother", "चाचा - पिता के छोटे भाई"], chachi: ["Chachi - chacha's wife", "चाची - चाचा की पत्नी"], bua: ["Bua - father's sister", "बुआ - पिता की बहन"], fufa: ["Fufa - bua's husband", "फूफा - बुआ के पति"],
  cousinBrother: ["Cousin brother", "चचेरे / ममेरे / मौसेरे / फुफेरे भाई"], cousinSister: ["Cousin sister", "चचेरी / ममेरी / मौसेरी / फुफेरी बहन"], jiju: ["Sister's husband", "जीजा - बहन के पति"], bhabhi: ["Brother's wife", "भाभी - भाई की पत्नी"],
  shri: ["Shri", "श्री"], smt: ["Smt", "श्रीमती"], mr: ["Mr", "श्री"], mrs: ["Mrs", "श्रीमती"], ms: ["Ms", "सुश्री"], dr: ["Dr", "डॉ."], deceased: ["Late", "स्वर्गीय"], spouse: ["Spouse", "जीवनसाथी"], preferred: ["Preferred contact", "पसंदीदा संपर्क"], whatsapp: ["WhatsApp available", "व्हाट्सऐप उपलब्ध"],
  formerId: ["Former WhatsApp ID", "पूर्व व्हाट्सऐप ID"], event: ["Event reference", "कार्यक्रम का संदर्भ"],
  supplied: ["Member-provided details", "सदस्य द्वारा दी गई जानकारी"], continued: ["Continued", "जारी"], page: ["Page", "पृष्ठ"],
};

/** An explicit display allowlist also protects direct callers from exporting account/auth fields. */
function content(profile, language) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) fail("biodata_invalid_profile");
  const hi = language === "hi", t = key => copy[key]?.[hi ? 1 : 0] ?? "";
  const details = safeProfileDetails(profile), extras = safeProfileExtras(profile);
  const label = value => displayText(clean(value), language);
  const choice = key => key === "unknown" ? "" : t(key);
  // Names use a member's chosen alternate, never automatic transliteration.
  const name = clean((hi && details.nameHi) || profile.name, 120);
  const parentName = parent => clean((hi && details[`${parent}Hi`]) || profile[parent], 120);
  const sections = [], join = (items, separator = " · ") => items.filter(Boolean).join(separator);
  const digits = value => clean(value).replace(/[0-9]+/g, number => formatNumber(number, language));
  const section = (title, rows) => {
    const items = rows.filter(row => row.value);
    if (items.length) sections.push({ title: t(title), rows: items });
  };
  const row = (key, value) => ({ label: t(key), value });
  const date = value => {
    const raw = clean(value, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
    const parsed = new Date(`${raw}T00:00:00Z`);
    return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === raw
      ? new Intl.DateTimeFormat(hi ? "hi-IN-u-nu-deva" : "en-IN", { dateStyle: "long", timeZone: "UTC" }).format(parsed) : "";
  };
  section("basic", [row("dob", date(profile.dob)), row("gender", choice(profile.gender)), row("marital", choice(profile.marital)), row("height", Number.isFinite(profile.height) && profile.height > 0 ? formatHeight(profile.height, language) : ""), row("city", label(profile.city)), row("samaj", label(profile.samaj))]);
  section("educationWork", [row("education", label(profile.education)), row("work", choice(profile.work)), row("job", label(profile.job)), row("company", label(profile.company)), row("workCity", label(profile.workCity))]);
  const familyRows = [row("father", parentName("father")), row("mother", parentName("mother"))];
  for (const parent of ["father", "mother"]) {
    const work = extras.parentWork[parent];
    familyRows.push(row(`${parent}Work`, join([choice(work.type), label(work.role), label(work.organization)])));
  }
  for (const branch of ["dada", "dadi", "nana", "nani"]) familyRows.push(row(branch, label(profile.branches?.[branch] ?? (branch === "dada" ? profile.family : ""))));
  if (extras.familyBusiness.status === "yes") familyRows.push(row("familyBusiness", join([clean(extras.familyBusiness.name), clean(extras.familyBusiness.details)], "\n")));
  for (const key of ["brothersMarried", "brothersUnmarried", "sistersMarried", "sistersUnmarried"]) {
    const count = profile.siblingSummary?.[key];
    if (Number.isSafeInteger(count) && count >= 0 && count <= 99) familyRows.push(row(key, formatNumber(count, language)));
  }
  if (["divorced", "widowed"].includes(profile.marital)) {
    if (profile.children?.status === "none") familyRows.push(row("children", t("none")));
    if (profile.children?.status === "yes") {
      const count = profile.children.count;
      familyRows.push(row("children", join([t("childrenYes"), Number.isSafeInteger(count) && count > 0 ? `${t("count")}: ${formatNumber(count, language)}` : "", clean(profile.children.details)], "\n")));
    }
  }
  section("family", familyRows);
  const contacts = Array.isArray(profile.contacts) ? profile.contacts : [];
  if (contacts.length > 10) fail("biodata_too_long");
  section("contacts", contacts.map(contact => {
    const relation = contact?.relation === "relative" ? clean(contact.relationDetails) : choice(contact?.relation);
    return { label: join([relation, contact?.preferred === true ? t("preferred") : ""], "\n"), value: join([clean(contact?.name, 120), formatPhone(clean(contact?.phone, 30), language), contact?.whatsapp === true ? t("whatsapp") : ""], "\n") };
  }));
  section("introduction", [{ label: "", value: clean(profile.about) }]);
  const birth = details.birthDetails, community = details.communityDetails;
  section("birthCommunity", [row("birthPlace", label(birth.place)), row("birthTime", birth.time ? join([digits(birth.time), birth.timeStatus === "approximate" ? t("approximate") : ""]) : ""), row("sect", community.sect === "other" ? clean(community.sectOther) : choice(community.sect)), row("gotra", clean(community.gotra))]);
  section("moreEducation", details.educationHistory.map(item => ({ label: join([formatNumber(item.year, language), label(item.city)], "\n"), value: join([clean(item.qualification), clean(item.specialization), clean(item.institution)], "\n") })));
  section("addresses", details.addresses.map(item => ({ label: t(item.purpose === "family" ? "familyHome" : item.purpose), value: join([join([clean(item.line1), clean(item.locality)], ", "), join([label(item.city), label(item.district), label(item.state)], ", "), join([label(item.country), digits(item.pin)], " - ")], "\n") })));
  section("relatives", details.relatives.map(item => ({
    label: join([choice(item.relation), clean(item.relationDetails)], "\n"),
    value: join([join([item.livingStatus === "deceased" ? t("deceased") : "", choice(item.salutation), clean((hi && item.nameHi) || item.name)], " "), (hi && item.spouseNameHi) || item.spouseName ? `${t("spouse")}: ${clean((hi && item.spouseNameHi) || item.spouseName)}` : "", join([clean(item.occupation), clean(item.organization), label(item.city)]), clean(item.originNote)], "\n"),
  })));
  section("social", Object.entries(extras.socialLinks).filter(([, url]) => url).map(([platform, url]) => ({ label: { linkedin: "LinkedIn", instagram: "Instagram", facebook: "Facebook" }[platform], value: url, link: url })));
  const references = [row("formerId", clean(profile.formerId, 120))];
  if (profile.eventId && typeof profile.eventId === "object") references.push(row("event", join([clean(profile.eventId.eventName, 160), clean(profile.eventId.year, 4), clean(profile.eventId.code, 80)])));
  section("basic", references);
  const id = clean(profile.id, 120);
  const text = [name, id, ...sections.flatMap(s => [s.title, ...s.rows.flatMap(r => [r.label, r.value])])].join("\n");
  if (text.length > MAX_TEXT) fail("biodata_too_long");
  return { name, id, sections, text, t };
}

async function portrait(photo) {
  if (photo == null) return null;
  if (!Buffer.isBuffer(photo) || photo.length === 0 || photo.length > 2 * 1024 * 1024) fail("biodata_photo_invalid");
  try {
    const image = sharp(photo, { limitInputPixels: 24_000_000, failOn: "warning" });
    const meta = await image.metadata();
    if (!["jpeg", "png"].includes(meta.format) || (meta.pages ?? 1) !== 1) fail("biodata_photo_invalid");
    return await image.rotate().resize({ width: 600, height: 800, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer();
  } catch { fail("biodata_photo_invalid"); }
}

/** Two A4 designs with explicit page flow. No URLs or filesystem paths come from profile data. */
export async function renderBiodata(profile, { template = "classic", language = "en", photo = null } = {}) {
  if (!["classic", "modern"].includes(template) || !["en", "hi"].includes(language)) fail("biodata_invalid_options");
  const data = content(profile, language), embedded = fonts(), picture = await portrait(photo);
  const fontFor = (character, bold = false) => {
    const suffix = bold ? "Bold" : "Regular";
    const devanagari = /[\u0900-\u097f\u1cd0-\u1cff\ua8e0-\ua8ff\u200c\u200d]/u.test(character);
    const preferred = `${devanagari ? "NotoSansDevanagari" : "NotoSans"}-${suffix}`;
    if (["\n", "\u200c", "\u200d"].includes(character) || embedded[preferred].font.hasGlyphForCodePoint(character.codePointAt(0))) return preferred;
    const fallback = `${devanagari ? "NotoSans" : "NotoSansDevanagari"}-${suffix}`;
    if (embedded[fallback].font.hasGlyphForCodePoint(character.codePointAt(0))) return fallback;
    fail("biodata_unsupported_text");
  };
  for (const character of data.text) fontFor(character);
  const doc = new PDFDocument({ size: "A4", margin: 0, autoFirstPage: false, bufferPages: true, compress: true, pdfVersion: "1.7", lang: language === "hi" ? "hi-IN" : "en-IN", info: { Title: "Ishaan biodata", Author: "Ishaan", Subject: "Member-provided matrimonial profile", Creator: "Ishaan", Producer: "Ishaan" } });
  for (const [name, entry] of Object.entries(embedded)) doc.registerFont(name, entry.buffer);
  const chunks = [];
  let byteLength = 0;
  const output = new Promise((resolve, reject) => {
    doc.on("data", chunk => { byteLength += chunk.length; if (byteLength > MAX_BYTES) doc.destroy(Object.assign(new Error("biodata_too_long"), { code: "biodata_too_long" })); else chunks.push(chunk); });
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  // Avoid an unhandled rejection while synchronous layout is still in progress.
  output.catch(() => {});
  const modern = template === "modern", ink = "#203E3D", muted = "#657271", accent = modern ? "#23766F" : "#AD503C", pale = modern ? "#EAF3F0" : "#FBF2EB";
  const width = A4.width - MARGIN * 2, labelWidth = modern ? 134 : 145, gap = 16, valueX = MARGIN + labelWidth + gap, valueWidth = width - labelWidth - gap;
  let y = 0, pageCount = 0;
  const runs = (text, bold = false) => {
    const result = [];
    for (const character of text) {
      const font = fontFor(character, bold), previous = result.at(-1);
      if (previous?.font === font) previous.text += character; else result.push({ font, text: character });
    }
    return result;
  };
  const measure = (text, size, bold = false) => runs(text, bold).reduce((sum, run) => sum + doc.font(run.font).fontSize(size).widthOfString(run.text), 0);
  const line = (text, x, top, size = 10.5, color = ink, bold = false, href) => {
    let left = x;
    for (const run of runs(text, bold)) {
      doc.font(run.font).fontSize(size).fillColor(color).text(run.text, left, top + size * 1.08, { lineBreak: false, baseline: "alphabetic" });
      left += doc.widthOfString(run.text);
    }
    if (href) doc.link(x, top, left - x, size * 1.6, href);
  };
  const segmenter = new Intl.Segmenter(language, { granularity: "grapheme" });
  const wrap = (text, available, size, bold = false) => {
    const result = [];
    for (const paragraph of text.split("\n")) {
      let current = "";
      for (const word of paragraph.split(/\s+/u).filter(Boolean)) {
        const proposed = current ? `${current} ${word}` : word;
        if (measure(proposed, size, bold) <= available) { current = proposed; continue; }
        if (current) { result.push(current); current = ""; }
        if (measure(word, size, bold) <= available) { current = word; continue; }
        for (const { segment } of segmenter.segment(word)) {
          if (current && measure(current + segment, size, bold) > available) { result.push(current); current = ""; }
          if (measure(segment, size, bold) > available) fail("biodata_too_long");
          current += segment;
        }
      }
      result.push(current);
    }
    return result;
  };
  const addPage = (first = false) => {
    if (++pageCount > MAX_PAGES) fail("biodata_too_long");
    let nameSize = 28, nameLines = [];
    if (first) {
      const nameWidth = picture ? width - 125 : width;
      const headingName = data.name || data.t("biodata");
      nameLines = wrap(headingName, nameWidth, nameSize, true);
      while (nameLines.length > 2 && nameSize > 18) { nameSize -= 1; nameLines = wrap(headingName, nameWidth, nameSize, true); }
    }
    const headerBottom = first ? Math.max(modern ? 196 : 197, 88 + nameLines.length * nameSize * 1.35 + 41) : modern ? 83 : 82;
    doc.addPage();
    if (modern) {
      doc.rect(0, 0, A4.width, headerBottom - 4).fill(ink);
      doc.rect(0, headerBottom - 4, A4.width, 4).fill("#D5B793");
    } else {
      doc.rect(24, 24, A4.width - 48, A4.height - 48).lineWidth(0.6).stroke("#E5C8B8");
      doc.moveTo(MARGIN, headerBottom).lineTo(A4.width - MARGIN, headerBottom).lineWidth(1).stroke(accent);
    }
    const color = modern ? "#FFFFFF" : ink;
    if (first) {
      line(data.t("brand"), MARGIN, 36, 16, modern ? "#E6CBAE" : accent, true);
      line(data.t("biodata"), MARGIN, 62, 8.7, modern ? "#DCE8E4" : muted, true);
      nameLines.forEach((text, index) => line(text, MARGIN, 88 + index * (nameSize * 1.35), nameSize, color, true));
      const idY = Math.max(137, 94 + nameLines.length * nameSize * 1.35);
      line(data.id, MARGIN, idY, 10, modern ? "#DCE8E4" : muted);
      if (picture) {
        const px = A4.width - MARGIN - 99, py = 40;
        doc.roundedRect(px - 4, py - 4, 107, 140, 4).fill(modern ? "#EEF3EE" : pale);
        doc.image(picture, px, py, { fit: [99, 132], align: "center", valign: "center" });
      }
      y = headerBottom + 19;
    } else {
      line(data.t("brand"), MARGIN, 32, 13, modern ? "#E6CBAE" : accent, true);
      const heading = [data.id, data.t("continued")].filter(Boolean).join(" · ");
      line(heading, MARGIN, 55, 8.8, modern ? "#DCE8E4" : muted);
      y = 103;
    }
  };
  const ensure = height => { if (y + height > BOTTOM) addPage(); };
  const sectionHeading = (title, firstRow) => {
    const firstHeight = Math.max(firstRow.label ? wrap(firstRow.label, labelWidth, 9.1).length : 0, wrap(firstRow.value, firstRow.label ? valueWidth : width, 10.3).length) * 16 + 5;
    ensure(firstHeight < 540 ? firstHeight + 33 : 64);
    if (modern) {
      doc.roundedRect(MARGIN, y, width, 29, 4).fill(pale);
      doc.rect(MARGIN, y + 4, 3, 21).fill(accent);
      line(title, MARGIN + 12, y + 6, 11.2, ink, true);
    } else {
      line(title, MARGIN, y + 1, 12, accent, true);
      doc.moveTo(MARGIN, y + 25).lineTo(A4.width - MARGIN, y + 25).lineWidth(0.5).stroke("#E7D5C8");
    }
    y += 33;
  };
  const drawRow = item => {
    const size = 10.3, leading = 16;
    const labels = item.label ? wrap(item.label, labelWidth, 9.1) : [];
    const values = wrap(item.value, item.label ? valueWidth : width, size);
    const totalLines = Math.max(labels.length, values.length), h = totalLines * leading + 5;
    // Keep ordinary rows together. Very long rows continue at a line boundary.
    if (h < BOTTOM - 103) ensure(h);
    let index = 0;
    while (index < totalLines) {
      if (y + leading > BOTTOM) addPage();
      const count = Math.min(totalLines - index, Math.floor((BOTTOM - y) / leading));
      for (let offset = 0; offset < count; offset++) {
        const at = index + offset;
        if (labels[at]) line(labels[at], MARGIN, y + offset * leading, 9.1, muted);
        if (values[at]) line(values[at], item.label ? valueX : MARGIN, y + offset * leading, size, item.link ? accent : ink, false, item.link);
      }
      y += count * leading;
      index += count;
    }
    y += 5;
  };
  try {
    addPage(true);
    for (const section of data.sections) {
      sectionHeading(section.title, section.rows[0]);
      for (const item of section.rows) drawRow(item);
      y += 5;
    }
    for (let page = 0; page < pageCount; page++) {
      doc.switchToPage(page);
      doc.moveTo(MARGIN, 796).lineTo(A4.width - MARGIN, 796).lineWidth(0.4).stroke(modern ? "#C7D7D2" : "#E7D5C8");
      line(data.t("supplied"), MARGIN, 804, 7.8, muted);
      const footer = `${data.t("page")} ${formatNumber(page + 1, language)} / ${formatNumber(pageCount, language)}`;
      line(footer, A4.width - MARGIN - measure(footer, 7.8), 804, 7.8, muted);
    }
    doc.end();
    return await output;
  } catch (error) {
    doc.destroy();
    throw error;
  }
}
