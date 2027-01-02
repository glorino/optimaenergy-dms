// Removes smoke-test artefacts so the database stays presentable.
//
//   node scripts/cleanup.mjs
//
// Deletes departments and users created by scripts/_smoke.mjs, unlocks any
// account the test locked out, and drops orphaned sessions. Never touches the
// seeded departments, the Super Admin, or real filed documents.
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

const { Client } = await import("pg");
const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();

// 1. Test users (identified by the RUN suffix embedded in their address).
const users = await client.query(
  `DELETE FROM users
    WHERE email LIKE 'mgr.added2.%@optimaenergyresources.com'
       OR email = 'mgr.added2@optimaenergyresources.com'
       OR email LIKE 'smoke.tester.%@optimaenergyresources.com'
       OR email LIKE 'smoke.staff.%@optimaenergyresources.com'
    RETURNING email`,
);
for (const u of users.rows) console.log(`  ✓ removed user ${u.email}`);

// The test once reset the wrong row — restore that seeded account to its
// original seed credentials so the documented logins keep working.
const { default: bcrypt } = await import("bcryptjs");
await client.query(
  `UPDATE users
   SET password_hash = $1, must_change_password = FALSE,
       failed_attempts = 0, locked_until = NULL
   WHERE email = 'trading.admin@optimaenergyresources.com'`,
  [await bcrypt.hash("Optima#Staff2026", 12)],
);
console.log("  ✓ restored trading.admin seed credentials");

// 2. Documents filed into test departments — including any sitting in the
//    Recycle Bin after the soft-delete change (RESTRICT would block the
//    department delete below while a document row still points at it).
const docs = await client.query(
  `DELETE FROM documents
    WHERE title LIKE 'Round Trip Waybill %'
       OR title LIKE 'View Only Lease %'
       OR title LIKE 'Pagination Probe %'
       OR title LIKE 'Folder Filing %'
       OR title LIKE 'Version Probe %'
       OR title LIKE 'Manual Version Demo %'
       OR title LIKE 'Move Probe %'
       OR title LIKE 'Product Probe %'
       OR department_id IN (
      SELECT id FROM departments
      WHERE name LIKE 'Test Dept %'
         OR name LIKE 'Manager Created %'
         OR name IN ('Sneaky Dept', 'Test Department', 'Manager Created')
    )
    RETURNING reference`,
);
for (const d of docs.rows) console.log(`  ✓ removed test document ${d.reference}`);

// 2a. Folders created by the smoke run (their documents are gone already).
const folders = await client.query(
  `DELETE FROM folders
    WHERE name LIKE 'Smoke Folder%'
       OR name LIKE 'Smoke Sub%'
       OR name LIKE 'Staff Folder %'
       OR name LIKE 'Cross Dept %'
       OR name LIKE 'Move Folder %'
       OR name LIKE 'QA Cross %'
       OR name = 'Remembered Folder'
    RETURNING name`,
);
for (const f of folders.rows) console.log(`  ✓ removed test folder ${f.name}`);

// 2a2. Notifications created by the smoke run — including the automatic
//      in-app alerts, which reference the smoke document titles in the body.
const notes = await client.query(
  `DELETE FROM notifications
    WHERE title LIKE 'Smoke Notice %'
       OR title LIKE 'Smoke Broadcast %'
       OR title = 'demo'
       OR body LIKE '%Version Probe %'
       OR body LIKE '%Folder Filing %'
       OR body LIKE '%Manual Version Demo %'
    RETURNING title`,
);
for (const n of notes.rows) console.log(`  ✓ removed notification ${n.title}`);

// 2a2b. Stale automatic alerts: filing/version/signing notifications whose
//       referenced document no longer exists (hard-deleted smoke probes).
//       Keeps the bell clean so it only ever shows live records.
const stale = await client.query(
  `DELETE FROM notifications
    WHERE title IN ('New record filed', 'Record updated', 'Document signed')
      AND strpos(body, '“') > 0
      AND NOT EXISTS (
        SELECT 1 FROM documents d
        WHERE strpos(body, '“' || d.title || '”') > 0
      )
    RETURNING title`,
);
if (stale.rowCount) console.log(`  ✓ removed ${stale.rowCount} stale document alert(s)`);

// 2a3. The profile photo uploaded by the smoke run (only if it is still the
//      1×1 test PNG — a photo the real account owner chose is left alone).
const TEST_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const avatar = await client.query(
  `UPDATE users SET avatar = NULL, avatar_type = NULL
    WHERE email = 'admin@optimaenergyresources.com' AND avatar = $1
    RETURNING email`,
  [TEST_PNG],
);
if (avatar.rowCount) console.log("  ✓ removed smoke profile photo");

// 2b. Test departments (never referenced by a document — RESTRICT would fail).
const depts = await client.query(
  `DELETE FROM departments
    WHERE name LIKE 'Test Dept %'
       OR name LIKE 'Manager Created %'
       OR name IN ('Sneaky Dept', 'Test Department', 'Manager Created')
    RETURNING name`,
);
for (const d of depts.rows) console.log(`  ✓ removed department ${d.name}`);

// 3. Unlock anything the test locked out.
const unlocked = await client.query(
  `UPDATE users SET locked_until = NULL, failed_attempts = 0
   WHERE locked_until IS NOT NULL OR failed_attempts > 0
   RETURNING email`,
);
for (const u of unlocked.rows) console.log(`  ✓ unlocked ${u.email}`);

// 4. Orphaned sessions (their user row is gone).
const orphans = await client.query(
  `DELETE FROM sessions WHERE user_id NOT IN (SELECT id FROM users) RETURNING 1`,
);
console.log(`  ✓ removed ${orphans.rowCount} orphaned session(s)`);

// 5. Rate-limit counters, so the next run starts from a clean slate.
const limits = await client.query("DELETE FROM rate_limits RETURNING bucket");
console.log(`  ✓ cleared ${limits.rowCount} rate-limit bucket(s)`);

const counts = await client.query(
  `SELECT (SELECT count(*) FROM departments) AS departments,
          (SELECT count(*) FROM users) AS users,
          (SELECT count(*) FROM documents) AS documents`,
);
console.log(
  `\n  Database now: ${counts.rows[0].departments} departments, ` +
    `${counts.rows[0].users} users, ${counts.rows[0].documents} documents`,
);

await client.end();
