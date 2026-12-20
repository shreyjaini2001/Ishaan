/** Display-only translations for the controlled catalogue and fictional demo data.
 * User-entered names and prose need their owner's reviewed Hindi spelling; never
 * guess it or replace canonical fields with these labels when saving/searching.
 */
const hindiLabels = new Map(Object.entries({
  "Aarav Jain": "आरव जैन",
  "Ananya Jain": "अनन्या जैन",
  "Kavya Jain": "काव्या जैन",
  "Rhea Jain": "रिया जैन",
  "Nisha Jain": "निशा जैन",
  "Dev Jain": "देव जैन",
  "Mihir Jain": "मिहिर जैन",
  "Suresh Jain": "सुरेश जैन",
  "Rekha Jain": "रेखा जैन",
  "Vinay Jain": "विनय जैन",
  "Neeta Jain": "नीता जैन",
  "Deepak Jain": "दीपक जैन",
  "Smita Jain": "स्मिता जैन",
  "Nitin Jain": "नितिन जैन",
  "Sarita Jain": "सरिता जैन",
  "Ramesh Jain": "रमेश जैन",
  "Poonam Jain": "पूनम जैन",
  "Prakash Jain": "प्रकाश जैन",
  "Sunita Jain": "सुनीता जैन",
  "Mahesh Jain": "महेश जैन",
  "Kusum Jain": "कुसुम जैन",
  "Harish Jain": "हरीश जैन",
  "Ishaan Steward": "ईशान व्यवस्थापक",
  "Ishaan Matchmaker": "ईशान मैचमेकर",
  Jain: "जैन",
  Porwad: "पोरवाड़",
  "Porwad Samaj": "पोरवाड़ समाज",
  Pune: "पुणे",
  Indore: "इंदौर",
  Bengaluru: "बेंगलुरु",
  Ahmedabad: "अहमदाबाद",
  Mumbai: "मुंबई",
  Baraslay: "बरसलाय",
  Sattu: "सत्तू",
  Balkhad: "बलखड़",
  Nanaji: "नानाजी",
  Unknown: "अज्ञात",
  "Product designer": "उत्पाद डिज़ाइनर",
  Architect: "वास्तुकार",
  "Product manager": "उत्पाद प्रबंधक",
  "Chartered accountant": "चार्टर्ड अकाउंटेंट",
  "Software engineer": "सॉफ़्टवेयर इंजीनियर",
  "Business owner": "व्यवसायी",
  "Civil engineer": "सिविल इंजीनियर",
  "B.Des · Design": "बी.डिज़. · डिज़ाइन",
  "B.Arch · Architecture": "बी.आर्क. · वास्तुकला",
  "B.E. · Computer science": "बी.ई. · कंप्यूटर विज्ञान",
  "CA · Commerce": "सी.ए. · वाणिज्य",
  "M.Tech · Technology": "एम.टेक. · प्रौद्योगिकी",
  "MBA · Business": "एम.बी.ए. · व्यवसाय",
  "B.E. · Civil engineering": "बी.ई. · सिविल इंजीनियरिंग",
  "Example Studio": "एग्ज़ाम्पल स्टूडियो",
  "Atelier Example": "अटेलियर एग्ज़ाम्पल",
  "Example Labs": "एग्ज़ाम्पल लैब्स",
  "Example Advisory": "एग्ज़ाम्पल एडवाइज़री",
  "Example Systems": "एग्ज़ाम्पल सिस्टम्स",
  "Example Ventures": "एग्ज़ाम्पल वेंचर्स",
  "Example Infrastructure": "एग्ज़ाम्पल इन्फ्रास्ट्रक्चर",
}));

export function displayText(value, lang) {
  const text = String(value ?? "");
  return lang === "hi" ? (hindiLabels.get(text) ?? text) : text;
}

/** Search the same curated labels that the UI displays; never infer identity. */
export function displaySearchAliases(query) {
  const q = String(query ?? "").trim().toLocaleLowerCase();
  return q ? [...hindiLabels].filter(([, hindi]) => hindi.toLocaleLowerCase().includes(q)).map(([canonical]) => canonical) : [];
}

const devanagari = "०१२३४५६७८९";
const localizeDigits = (value) => value.replace(/[0-9]/g, (digit) => devanagari[Number(digit)]);

/** Quantities only. IDs, dates, codes, and arbitrary prose remain unchanged. */
export function formatNumber(value, lang) {
  const text = String(value ?? "");
  return lang === "hi" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)
    ? localizeDigits(text)
    : text;
}

export function formatHeight(value, lang) {
  if (value == null || String(value).trim() === "" || !Number.isFinite(Number(value)) || Number(value) <= 0)
    return lang === "hi" ? "अज्ञात" : "Unknown";
  // Round the total once so twelve inches carries into the next foot.
  const convertedInches = Number(value) / 2.54;
  // Compensate only for floating-point noise at an exact half-inch boundary.
  const totalInches = Math.round(convertedInches + Number.EPSILON * convertedInches);
  const feet = Math.floor(totalInches / 12), inches = totalInches % 12;
  return `${formatNumber(feet, lang)} ${lang === "hi" ? "फ़ीट" : "ft"} ${formatNumber(inches, lang)} ${lang === "hi" ? "इंच" : "in"} (${formatNumber(value, lang)} ${lang === "hi" ? "सेमी" : "cm"})`;
}

/** Labels only: callers must keep the original phone for editing, copying and links. */
export function formatPhone(value, lang) {
  const text = String(value ?? "");
  return lang === "hi" && /^\+?[0-9०-९ ()-]+$/.test(text) ? localizeDigits(text) : text;
}
