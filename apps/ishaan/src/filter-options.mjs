import { formatHeight, formatNumber } from "./display.mjs";
import { asciiDigits } from "./profile-fields.mjs";

const bounds = { minAge: [18, 100, "maxAge"], maxAge: [18, 100, "minAge"], minHeight: [100, 230, "maxHeight"], maxHeight: [100, 230, "minHeight"] };
function quantity(value, min, max) {
  const text = asciiDigits(value).trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) && number >= min && number <= max ? number : null;
}
function options(lang, current, min, max, label) {
  const values = Array.from({ length: max - min + 1 }, (_, index) => min + index);
  // Preserve a precise height produced by search (e.g. 5 ft = 152.4 cm).
  // Whole-inch labels are display-only: selecting a filter must not round stored cm.
  const selected = quantity(current, min, max);
  if (selected !== null && !values.includes(selected)) values.push(selected);
  return [{ value: "", label: lang === "hi" ? "कोई भी" : "Any" }, ...values.sort((a, b) => a - b).map((value) => ({ value: String(value), label: label(value) }))];
}
export function ageFilterOptions(lang, current = "") {
  return options(lang, current, 18, 100, (value) => `${formatNumber(value, lang)} ${lang === "hi" ? "वर्ष" : "years"}`);
}
export function heightFilterOptions(lang, current = "") {
  return options(lang, current, 100, 230, (value) => formatHeight(value, lang));
}
/** Update one bound, clearing the opposite bound only when it contradicts it. */
export function setFilterBound(filters, key, value) {
  if (!Object.hasOwn(bounds, key)) return filters;
  const [min, max, opposite] = bounds[key];
  const next = quantity(value, min, max);
  const result = { ...filters, [key]: next === null ? "" : String(next) };
  const other = quantity(filters[opposite], min, max);
  if (next !== null && other !== null && (key.startsWith("min") ? next > other : next < other)) result[opposite] = "";
  return result;
}
