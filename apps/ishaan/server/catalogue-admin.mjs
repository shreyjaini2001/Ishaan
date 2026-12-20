import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { IshaanStore } from "./store.mjs";

// Local operator command only. There is intentionally no HTTP elevation route.
export function parseCatalogueAdminArgs(args) {
  const positional = [];
  let allowDevAuth = false, explicitDb = false, dbPath = fileURLToPath(new URL("./data/ishaan.sqlite", import.meta.url));
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--dev-auth" && !allowDevAuth) allowDevAuth = true;
    else if (args[i] === "--db" && !explicitDb && args[i + 1] && !args[i + 1].startsWith("--")) { dbPath = resolve(args[++i]); explicitDb = true; }
    else positional.push(args[i]);
  }
  if (!allowDevAuth || positional.length !== 2 || !["grant", "revoke"].includes(positional[0]) || !/^[A-Za-z0-9_-]{1,120}$/.test(positional[1])) {
    throw new Error("Usage: node server/catalogue-admin.mjs --dev-auth [--db PATH] grant|revoke ACCOUNT_ID");
  }
  return { dbPath, allowDevAuth, accountId: positional[1], enabled: positional[0] === "grant" };
}
export function runCatalogueAdmin(args) {
  const { dbPath, allowDevAuth, accountId, enabled } = parseCatalogueAdminArgs(args);
  if (!existsSync(dbPath)) throw new Error("The local database must already exist. Create the member account before assigning catalogue review access.");
  const store = new IshaanStore({ dbPath, allowDevAuth });
  try { return store.catalogue.setReviewer(accountId, enabled); }
  finally { store.close(); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = runCatalogueAdmin(process.argv.slice(2));
  console.log(result.changed ? "Local catalogue reviewer access updated." : "Local catalogue reviewer access already matches the request.");
}
