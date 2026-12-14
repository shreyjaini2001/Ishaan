import { Worker } from "node:worker_threads";
import { asciiDigits, feetInchesToCm } from "../src/profile-fields.mjs";
import { fail } from "./validation.mjs";

const labels = {
  name: ["candidate name", "name of candidate", "प्रत्याशी का नाम", "अभ्यर्थी का नाम"],
  dob: ["date of birth", "birth date", "dob", "जन्म दिनांक", "जन्म तिथि", "जन्मतिथि"],
  height: ["height", "ऊँचाई", "ऊंचाई", "कद"],
  city: ["city", "current city", "शहर", "वर्तमान शहर"],
  workCity: ["work city", "job location", "कार्य शहर", "कार्यस्थल का शहर"],
  education: ["education", "qualification", "शिक्षा", "शैक्षणिक योग्यता"],
  job: ["occupation", "designation", "job title", "पेशा", "पद"],
  company: ["company", "company name", "employer", "कंपनी", "कंपनी का नाम"],
  father: ["father", "father's name", "father name", "पिता का नाम"],
  mother: ["mother", "mother's name", "mother name", "माता का नाम"],
};
const fieldsByLabel = new Map(
  Object.entries(labels).flatMap(([field, names]) =>
    names.map((name) => [name, field]),
  ),
);
const nameFields = new Set(["name", "father", "mother"]);

function birthDate(value) {
  value = asciiDigits(value);
  const indian = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(value);
  if (indian) {
    if (Number(indian[1]) <= 12) return "";
    value = `${indian[3]}-${indian[2]}-${indian[1]}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
    ? value
    : "";
}

function heightInCm(value) {
  value = asciiDigits(value);
  const metric = /^(\d{3}(?:\.\d)?)\s*(?:cm|सेमी\.?|सेंटीमीटर)$/iu.exec(value);
  const imperial = /^(\d)\s*(?:['′]|ft\.?|feet|फीट)\s*(?:(\d{1,2})\s*(?:["″]|in\.?|inches|इंच)?)?$/iu.exec(value);
  const cm = metric
    ? Number(metric[1])
    : imperial && feetInchesToCm(imperial[1], imperial[2] ?? "0");
  return cm >= 100 && cm <= 230 ? String(cm) : "";
}

function suggestionValue(field, value) {
  if (field === "dob") return birthDate(value);
  if (field === "height") return heightInCm(value);
  if (!/\p{L}/u.test(value) || /@|\d(?:[ +().-]*\d){6}/u.test(asciiDigits(value))) return "";
  if (/^(?:unknown|n\/?a|not provided|अज्ञात|उपलब्ध नहीं)$/iu.test(value)) return "";
  if (nameFields.has(field) && !/^[\p{L}\p{M}. '’\-]+$/u.test(value)) return "";
  return value;
}

/** Review candidates from explicit, unambiguous label/value rows. No raw PDF text leaves the worker. */
export function suggestBiodataFields(lines) {
  const seen = new Map();
  for (const raw of lines) {
    if (/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(raw.replace(/\t/g, " "))) continue;
    const line = raw.normalize("NFC").replace(/\s+/gu, " ").trim();
    const entry = /^([^:：]{1,60})[:：]\s*([^:：]{1,160})$/u.exec(line);
    const field = entry && fieldsByLabel.get(entry[1].trim().toLowerCase().replaceAll("’", "'"));
    if (!field) continue;
    const value = suggestionValue(field, entry[2].trim());
    if (!seen.has(field)) seen.set(field, value);
    else if (seen.get(field) !== value) seen.set(field, "");
  }
  return [...seen].flatMap(([field, value]) => value ? [{ field, value }] : []);
}

const maxConcurrentParses = 2;
let concurrentParses = 0;

/** Parse locally with a short deadline and an isolated JS heap. Uploaded data is never executed. */
export async function readBiodataSuggestions(bytes) {
  if (concurrentParses >= maxConcurrentParses) fail(429, "biodata_busy");
  concurrentParses++;
  let worker;
  let timer;
  try {
    const input = Uint8Array.from(bytes);
    worker = new Worker(new URL("./biodata-worker.mjs", import.meta.url), {
      workerData: input,
      transferList: [input.buffer],
      // Tests and local callers may set flags such as --input-type that only apply to their entry point.
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 24 },
      stdout: true,
      stderr: true,
    });
    worker.stdout.resume();
    worker.stderr.resume();
    const result = await new Promise((resolve) => {
      timer = setTimeout(() => resolve({ error: "biodata_timeout" }), 6000);
      worker.once("message", resolve);
      worker.once("error", () => resolve({ error: "unsupported_biodata" }));
      worker.once("exit", () => resolve({ error: "unsupported_biodata" }));
    });
    if (result.error) {
      if (result.error === "biodata_timeout") fail(422, "biodata_timeout");
      if (result.error === "malformed_biodata") fail(422, "malformed_biodata");
      fail(422, "unsupported_biodata");
    }
    return result;
  } finally {
    clearTimeout(timer);
    try {
      if (worker) await worker.terminate();
    } finally {
      concurrentParses--;
    }
  }
}
