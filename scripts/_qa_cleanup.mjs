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
const c = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();

// 1. Restore the seeded demo record the drag-drop QA moved (audit shows it
//    was uploaded unfiled — no folder existed at upload time).
const restored = await c.query(
  `UPDATE documents SET folder_id = NULL
    WHERE id = 'a0df8927-b411-42fe-8239-94059f4fd3d4' AND folder_id IS NOT NULL
    RETURNING title`,
);
for (const r of restored.rows) console.log(`  ✓ restored ${r.title} to Unfiled`);

// 2. The browser QA probe document (hard delete cascades files/versions/sigs).
const docs = await c.query(
  `DELETE FROM documents WHERE title = 'QA Signature Flow Probe' RETURNING reference`,
);
for (const d of docs.rows) console.log(`  ✓ removed probe ${d.reference}`);

// 3. The folder the QA drag-drop created.
const folders = await c.query(
  `DELETE FROM folders WHERE name = 'QA Drop Test' RETURNING name`,
);
for (const f of folders.rows) console.log(`  ✓ removed folder ${f.name}`);

// 4. The probe's bell entries ("New record filed" / "Document signed").
const stale = await c.query(
  `DELETE FROM notifications
    WHERE title IN ('New record filed', 'Record updated', 'Document signed')
      AND body LIKE '%QA Signature Flow Probe%'
    RETURNING title`,
);
if (stale.rowCount) console.log(`  ✓ removed ${stale.rowCount} stale document alert(s)`);

const counts = await c.query(
  `SELECT (SELECT count(*) FROM documents) AS documents,
          (SELECT count(*) FROM folders WHERE name = 'QA Drop Test') AS qa_folders,
          (SELECT count(*) FROM notifications WHERE read_at IS NULL) AS unread`,
);
console.log("  state:", counts.rows[0]);

await c.end();
