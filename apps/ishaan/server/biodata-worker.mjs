import { parentPort, workerData } from "node:worker_threads";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { suggestBiodataFields } from "./biodata-extraction.mjs";

const maxPages = 12;
const maxTextLength = 32_768;
const maxItems = 8_192;

async function extract() {
  const loading = getDocument({
    data: workerData,
    stopAtErrors: true,
    enableXfa: false,
    disableFontFace: true,
    isEvalSupported: false,
    useWasm: false,
    useSystemFonts: false,
    useWorkerFetch: false,
    verbosity: 0,
  });
  const pdf = await loading.promise;
  if (pdf.numPages < 1 || pdf.numPages > maxPages) return { error: "unsupported_biodata" };
  const lines = [];
  let textLength = 0;
  let itemCount = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const reader = page.streamTextContent().getReader();
    let line = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const item of value.items) {
        if (typeof item.str !== "string") continue;
        textLength += item.str.length;
        itemCount++;
        if (textLength > maxTextLength || itemCount > maxItems) {
          return { error: "unsupported_biodata" };
        }
        line += item.str;
        if (item.hasEOL) {
          lines.push(line);
          line = "";
        }
      }
    }
    lines.push(line);
    page.cleanup();
  }
  const suggestions = suggestBiodataFields(lines);
  const status = suggestions.length ? "review" : lines.some((line) => line.trim()) ? "no_fields" : "no_text";
  return { status, suggestions };
}

try {
  parentPort.postMessage(await extract());
} catch (error) {
  parentPort.postMessage({ error: error?.name === "PasswordException" ? "unsupported_biodata" : "malformed_biodata" });
}
