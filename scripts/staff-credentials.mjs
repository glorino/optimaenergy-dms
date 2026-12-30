// Generates a unique username and a strong unique password for every STAFF
// account across all departments, then prints a credential table for hand-out.
//
//   node scripts/staff-credentials.mjs
//
// The passwords meet the app policy (10+ chars, upper + lower + digit +
// symbol) and are written straight to the database with
// `must_change_password = FALSE`, so the printed logins work immediately.
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { randomBytes } from "node:crypto";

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

const { default: bcrypt } = await import("bcryptjs");
const { Client } = await import("pg");
const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();

// --- password generator (unambiguous alphabet, policy-compliant) -----------
const UPPERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I / O
const LOWERS = "abcdefghijkmnpqrstuvwxyz"; // no l / o
const DIGITS = "23456789"; // no 0 / 1
const SYMBOLS = "#!%&*+-=?";

function pick(set, n) {
  const bytes = randomBytes(n);
  let out = "";
  for (let i = 0; i < n; i++) out += set[bytes[i] % set.length];
  return out;
}

function genPassword() {
  // "Opt" + 4 lower + 2 digits + 3 upper + symbol + 2 lower  → 15 chars.
  return `Opt${pick(LOWERS, 4)}${pick(DIGITS, 2)}${pick(UPPERS, 3)}${pick(SYMBOLS, 1)}${pick(LOWERS, 2)}`;
}

// --- every STAFF account ---------------------------------------------------
const { rows } = await client.query(
  `SELECT u.id, u.email, u.name, u.username, u.is_active,
          d.name AS department_name
     FROM users u
     LEFT JOIN departments d ON d.id = u.department_id
    WHERE u.role = 'STAFF'
    ORDER BY d.name NULLS LAST, u.name`,
);

if (!rows.length) {
  console.log("No STAFF accounts found.");
  await client.end();
  process.exit(0);
}

const generated = new Set();
const table = [];

for (const row of rows) {
  // Unique username: email local-part, numbered on collision.
  const base = (row.email ?? "").split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "") || "user";
  let username = base;
  for (let n = 2; n <= 99; n++) {
    const clash = await client.query(
      `SELECT 1 FROM users WHERE lower(username) = $1 AND id <> $2 LIMIT 1`,
      [username, row.id],
    );
    if (!clash.rows.length) break;
    username = `${base}${n}`;
  }

  // Unique password per account.
  let pw = genPassword();
  while (generated.has(pw)) pw = genPassword();
  generated.add(pw);

  const hash = await bcrypt.hash(pw, 10);
  await client.query(
    `UPDATE users
        SET username = $1,
            password_hash = $2,
            must_change_password = FALSE,
            failed_attempts = 0,
            locked_until = NULL,
            password_changed_at = now()
      WHERE id = $3`,
    [username, hash, row.id],
  );

  table.push({
    name: row.name,
    department: row.department_name ?? "—",
    username,
    password: pw,
    email: row.email,
    active: row.is_active,
  });
}

await client.end();

// --- print ----------------------------------------------------------------
const cols = [
  ["NAME", (r) => r.name],
  ["DEPARTMENT", (r) => r.department],
  ["USERNAME", (r) => r.username],
  ["PASSWORD", (r) => r.password],
  ["EMAIL", (r) => r.email],
];
const widths = cols.map(([h, get]) =>
  Math.max(h.length, ...table.map((r) => String(get(r)).length)),
);
const line = (cells) => cells.map((c, i) => String(c).padEnd(widths[i])).join("  ");

console.log("\n=== STAFF CREDENTIALS (unique username + password each) ===\n");
console.log(line(cols.map(([h]) => h)));
console.log(line(widths.map((w) => "-".repeat(w))));
for (const r of table) console.log(line(cols.map(([, get]) => get(r))));

console.log("\n=== UNCHANGED DEMO LOGINS ===\n");
console.log("  Super Admin   admin@optimaenergyresources.com              / Optima#Admin2026");
console.log("  Manager       manager@optimaenergyresources.com            / Optima#Manager2026");
console.log("  Dept Admin    trading.admin@optimaenergyresources.com      / Optima#Staff2026");

console.log(`\n${table.length} staff account(s) updated. Same credentials work locally and at`);
console.log("https://optimaenergy.vercel.app (sign in with username or email).\n");
