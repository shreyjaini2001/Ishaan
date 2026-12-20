/** Approved example labels. These are catalogue identities, never person identities. */
export const INITIAL_PARIVAARS = [
  { id: "parivaar-baraslay", name: "Baraslay", nameHi: "बरसलाय", context: "", aliases: [] },
  { id: "parivaar-sattu", name: "Sattu", nameHi: "सत्तू", context: "", aliases: [] },
  { id: "parivaar-balkhad", name: "Balkhad", nameHi: "बलखड़", context: "", aliases: [] },
  { id: "parivaar-nanaji", name: "Nanaji", nameHi: "नानाजी", context: "", aliases: [] },
];
export const FAMILY_BRANCHES = ["dada", "dadi", "nana", "nani"];

export function safeCatalogueText(value, max = 120) {
  if (typeof value !== "string" || value.length > max * 4) return false;
  // Hindi joiners are meaningful; other invisible formatting, bidi controls,
  // control characters and isolated UTF-16 surrogates are not accepted.
  if (/[\p{Cc}\p{Cs}]/u.test(value) || /\p{Cf}/u.test(value.replace(/[\u200c\u200d]/g, ""))) return false;
  return [...value.normalize("NFC")].length <= max;
}
export function normalizeCatalogueName(value) {
  return typeof value === "string" ? value.normalize("NFC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("en-IN") : "";
}
export const catalogueLabels = entry => [entry.name, entry.nameHi, ...(entry.aliases ?? [])].filter(Boolean);
export const catalogueLabel = (entry, lang) => lang === "hi" && entry.nameHi ? entry.nameHi : entry.name;
export function resolveParivaar(entries, value) {
  const normalized = normalizeCatalogueName(value);
  if (!normalized) return null;
  const matches = entries.filter(entry => catalogueLabels(entry).some(label => normalizeCatalogueName(label) === normalized));
  return matches.length === 1 ? matches[0] : null;
}

function editDistance(left, right, maximum) {
  const a = [...left], b = [...right];
  if (Math.abs(a.length - b.length) > maximum) return maximum + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...next) > maximum) return maximum + 1;
    row = next;
  }
  return row[b.length];
}

/** Deterministic spelling suggestions, not AI, translation, or an identity merge. */
export function suggestParivaars(entries, query, limit = 5) {
  if (!safeCatalogueText(query) || !Number.isInteger(limit) || limit < 1) return [];
  const q = normalizeCatalogueName(query);
  if (!q) return [];
  const maximum = [...q].length >= 7 ? 2 : 1;
  return entries.map((entry, order) => {
    const score = Math.min(...catalogueLabels(entry).map(label => {
      const value = normalizeCatalogueName(label);
      if (value === q) return 0;
      if ([...q].length >= 2 && value.startsWith(q)) return 1;
      if ([...q].length >= 3 && value.includes(q)) return 2;
      if ([...q].length < 3) return Infinity;
      const distance = editDistance(q, value, maximum);
      return distance <= maximum ? 3 + distance : Infinity;
    }));
    return { entry, order, score };
  }).filter(item => Number.isFinite(item.score)).sort((a, b) => a.score - b.score || a.order - b.order).slice(0, Math.min(limit, 20)).map(item => item.entry);
}
