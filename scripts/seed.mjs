// Seeds the initial Super Admin, sample departments and a demo document set.
//
//   node scripts/seed.mjs              (safe: skips if a Super Admin exists)
//   node scripts/seed.mjs --force      (re-runs)
//
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { randomBytes, createHash } from "node:crypto";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

async function loadEnv() {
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
}

async function hashPassword(plain) {
  const { default: bcrypt } = await import("bcryptjs");
  return bcrypt.hash(plain, 12);
}

const DEPARTMENTS = [
  { name: "Trading & Supply", code: "TRD", description: "AGO and PMS trading, supplier leases and allocation records." },
  { name: "Operations", code: "OPS", description: "Waybills, delivery notes, depot operations and logistics records." },
  { name: "Account", code: "ACC", description: "Invoices, receipts, payment records and management accounts." },
  { name: "Commercial", code: "COM", description: "Customer agreements, counterparty correspondence and contracts." },
  { name: "HSE & Compliance", code: "HSE", description: "Regulatory filings, permits, HSE records and statutory returns." },
  { name: "Human Resources", code: "HR",  description: "Personnel files, contracts, leave and training records." },
  { name: "Admin", code: "ADM", description: "Administrative records, memos, circulars and office correspondence." },
  { name: "Maintenance & Technical", code: "MNT", description: "Maintenance logs, equipment history, repairs and technical reports." },
  { name: "Laboratory", code: "LAB", description: "Sample test results, quality analysis and laboratory reports." },
];

const DEFAULT_ADMIN = {
  email: "admin@optimaenergyresources.com",
  name: "Optima Administrator",
  password: "Optima#Admin2026",
  role: "SUPER_ADMIN",
};

async function main() {
  await loadEnv();
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set.");
    process.exit(1);
  }

  const { Client } = await import("pg");
  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();

  const force = process.argv.includes("--force");

  const existing = await client.query(
    `SELECT id, email FROM users WHERE role = 'SUPER_ADMIN' LIMIT 1`,
  );
  if (existing.rows.length && !force) {
    console.log("Super Admin already exists — skipping seed. (Use --force to re-run.)");
    console.log(`  → ${existing.rows[0].email}`);
    await client.end();
    return;
  }

  // ---------------------------------------------------------- Departments
  const deptIds = {};
  for (const d of DEPARTMENTS) {
    const r = await client.query(
      `INSERT INTO departments (name, code, description)
       VALUES ($1, $2, $3)
       ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description
       RETURNING id, name`,
      [d.name, d.code, d.description],
    );
    deptIds[d.code] = r.rows[0].id;
    console.log(`  ✓ department ${d.code} — ${d.name}`);
  }

  // --------------------------------------------------------- Super Admin
  const adminPw = process.env.SEED_ADMIN_PASSWORD ?? DEFAULT_ADMIN.password;
  const adminHash = await hashPassword(adminPw);

  const admin = await client.query(
    `INSERT INTO users (email, name, password_hash, role, department_id, job_title,
                        is_active, must_change_password, created_by)
     VALUES ($1, $2, $3, 'SUPER_ADMIN', NULL, 'System Administrator', TRUE, FALSE, NULL)
     ON CONFLICT (email) DO UPDATE SET role = 'SUPER_ADMIN', is_active = TRUE
     RETURNING id`,
    [DEFAULT_ADMIN.email.toLowerCase(), DEFAULT_ADMIN.name, adminHash],
  );
  const adminId = admin.rows[0].id;
  console.log(`  ✓ Super Admin — ${DEFAULT_ADMIN.email}`);

  // ------------------------------------------------------------ Manager
  const managerPw = "Optima#Manager2026";
  const managerHash = await hashPassword(managerPw);
  const manager = await client.query(
    `INSERT INTO users (email, name, password_hash, role, department_id, job_title,
                        is_active, must_change_password, created_by)
     VALUES ($1, $2, $3, 'MANAGER', NULL, 'Operations Manager', TRUE, FALSE, $4)
     ON CONFLICT (email) DO UPDATE SET role = 'MANAGER', is_active = TRUE
     RETURNING id`,
    ["manager@optimaenergyresources.com", "Operations Manager", managerHash, adminId],
  );
  console.log(`  ✓ Manager — manager@optimaenergyresources.com`);

  // --------------------------------------- Department Admin + Staff sample
  const samples = [
    { email: "trading.admin@optimaenergyresources.com", name: "Trading Supervisor", role: "DEPARTMENT_ADMIN", dept: "TRD", title: "Trading Supervisor" },
    { email: "j.okonkwo@optimaenergyresources.com", name: "Adaeze Okonkwo", role: "STAFF", dept: "OPS", title: "Documentation Officer" },
    { email: "t.balogun@optimaenergyresources.com", name: "Tunde Balogun", role: "STAFF", dept: "ACC", title: "Accounts Officer" },
  ];
  for (const s of samples) {
    const hash = await hashPassword("Optima#Staff2026");
    await client.query(
      `INSERT INTO users (email, name, password_hash, role, department_id, job_title,
                          is_active, must_change_password, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, FALSE, $7)
       ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role, department_id = EXCLUDED.department_id,
                                         must_change_password = FALSE`,
      [s.email, s.name, hash, s.role, deptIds[s.dept], s.title, adminId],
    );
    console.log(`  ✓ ${s.role} — ${s.email}`);
  }

  // ---------------------------------------------- Demo documents (AGO/PMS)
  const now = new Date();
  const year = now.getFullYear();
  const docs = [
    { title: "PMS Waybill — 3rd July", type: "WAYBILL", product: "PMS", dept: "OPS", cp: "AYO GLOBAL", days: 4 },
    { title: "PMS Waybill — 10 Feb", type: "WAYBILL", product: "PMS", dept: "OPS", cp: "SHIRLEY YA", days: 9 },
    { title: "AGO Waybill — Monthly Lift", type: "WAYBILL", product: "AGO", dept: "OPS", cp: "ECOBIZ", days: 12 },
    { title: "AGO Stock Report", type: "STOCK_REPORT", product: "AGO", dept: "TRD", cp: "AYO GLOBAL", days: 6 },
    { title: "PMS Stock Report — Depot", type: "STOCK_REPORT", product: "PMS", dept: "TRD", cp: "BISHOP", days: 15 },
    { title: "Supplier Lease — AGO Offtake", type: "SUPPLIER_LEASE", product: "AGO", dept: "TRD", cp: "NYTON MEUA", days: 30, access: "VIEW_ONLY" },
    { title: "PMS Invoice — Bulk Purchase", type: "INVOICE", product: "PMS", dept: "ACC", cp: "SHIRLEY YA", days: 8 },
    { title: "AGO Invoice — Q3 Delivery", type: "INVOICE", product: "AGO", dept: "ACC", cp: "ECOBIZ", days: 21 },
  ];

  let seqByPrefix = {};
  for (const d of docs) {
    const filed = new Date(now.getTime() - d.days * 86400000);
    const deptCode = DEPARTMENTS.find((x) => x.code === d.dept).code;
    const prefix = `OPT/${deptCode}/${d.type}/${year}`;
    seqByPrefix[prefix] = (seqByPrefix[prefix] ?? 0) + 1;
    const reference = `${prefix}/${String(seqByPrefix[prefix]).padStart(4, "0")}`;

    const body = Buffer.from(
      `Optima Energy Resources\n\n${d.title}\nReference: ${reference}\n` +
        `Product: ${d.product}\nCounterparty: ${d.cp}\nFiling year: ${year}\n\n` +
        `Demonstration record generated by the DMS seed script.`,
    );

    const inserted = await client.query(
      `INSERT INTO documents
         (reference, title, description, document_type, product, department_id,
          filing_year, filing_date, counterparty, status, confidentiality, tags,
          access_level, file_key, storage_driver, file_name, mime_type, size_bytes, sha256, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'ACTIVE','INTERNAL',$10,
               $16,$11,'postgres',$12,'text/plain',$13,$14,$15)
       RETURNING id`,
      [
        reference, d.title, `Demonstration ${d.product} record.`, d.type, d.product,
        deptIds[d.dept], year, filed.toISOString().slice(0, 10), d.cp,
        [d.product.toLowerCase(), d.type.toLowerCase()],
        `seed/${reference}.txt`, `${reference}.txt`,
        body.length, createHash("sha256").update(body).digest("hex"), adminId,
        d.access ?? "VIEW_DOWNLOAD",
      ],
    );

    await client.query(
      `INSERT INTO document_files (document_id, content) VALUES ($1, $2)`,
      [inserted.rows[0].id, body],
    );
    console.log(`  ✓ document ${reference}`);
  }

  // ------------------------------------------------------------- Audit
  await client.query(
    `INSERT INTO audit_logs (actor_id, actor_name, actor_role, action, entity_type, summary, metadata)
     VALUES ($1,$2,'SUPER_ADMIN','user.created','system','Database seeded',$3::jsonb)`,
    [adminId, DEFAULT_ADMIN.name, JSON.stringify({ script: "seed" })],
  );

  await client.end();

  console.log("\n──────────────────────────────────────────────");
  console.log(" Seed complete. Sign in with:");
  console.log("──────────────────────────────────────────────");
  console.log(`  Super Admin  ${DEFAULT_ADMIN.email}  /  ${adminPw}`);
  console.log(`  Manager      manager@optimaenergyresources.com  /  ${managerPw}`);
  console.log(`  Dept Admin   trading.admin@optimaenergyresources.com  /  Optima#Staff2026`);
  console.log(`  Staff        j.okonkwo@optimaenergyresources.com  /  Optima#Staff2026`);
  console.log("──────────────────────────────────────────────");
  console.log("  Change every password after first sign-in.\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
