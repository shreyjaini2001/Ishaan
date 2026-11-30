import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createIshaanServer } from "./http.mjs";

const args = process.argv.slice(2);
if (args.some((arg) => !["--dev-auth", "--seed"].includes(arg))) throw new Error("Usage: node server/index.mjs [--dev-auth] [--seed]");
const api = createIshaanServer({
  dbPath: resolve(fileURLToPath(new URL("./data/ishaan.sqlite", import.meta.url))),
  allowDevAuth: args.includes("--dev-auth"),
  seed: args.includes("--seed"),
});
try {
  const url = await api.listen(Number(process.env.ISHAAN_API_PORT ?? 8787));
  console.log(`Ishaan local development API: ${url}`);
  console.log("Development verification only. No SMS is sent. Do not enter real member data.");
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, async () => { await api.close(); process.exit(0); });
} catch (error) { await api.close(); throw error; }
