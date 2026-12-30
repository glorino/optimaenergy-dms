// Drops the public schema, re-applies migrations and re-seeds.
//
//   npm run db:reset -- --yes
//
// Destructive: all departments, users, documents, files and audit history are
// lost. The --yes flag is required so a stray `npm run db:reset` cannot wipe
// data by accident.
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

for (const file of [".env.local", ".env"]) {
  const p = path.join(root, file);
  if (!existsSync(p)) continue;
  for (const line of (await readFile(p, "utf8")).split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))
      v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

if (!process.argv.includes("--yes")) {
  console.log("\n  ⚠  This will DELETE every table in the public schema:");
  console.log("     departments, users, sessions, documents, document_files,");
  console.log("     document_versions, audit_logs, rate_limits, schema_migrations.\n");
  console.log("  Re-run with --yes to confirm:\n");
  console.log("      npm run db:reset -- --yes\n");
  process.exit(1);
}

const { Client } = await import("pg");
const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();

console.log("  → dropping schema public …");
try {
  await client.query("DROP SCHEMA IF EXISTS public CASCADE");
  await client.query("CREATE SCHEMA public");
  await client.query("GRANT ALL ON SCHEMA public TO public");
} catch (err) {
  console.error(`  ✗ could not drop the schema: ${err.message}`);
  await client.end();
  process.exit(1);
}
await client.end();

const { spawnSync } = await import("node:child_process");

console.log("  → applying migrations …");
const mig = spawnSync(process.execPath, ["scripts/migrate.mjs"], { cwd: root, stdio: "inherit" });
if (mig.status !== 0) process.exit(mig.status ?? 1);

console.log("  → seeding …");
const seed = spawnSync(process.execPath, ["scripts/seed.mjs", "--force"], {
  cwd: root,
  stdio: "inherit",
});
process.exit(seed.status ?? 1);
