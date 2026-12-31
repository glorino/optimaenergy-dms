/**
 * Provisions a dedicated login for every department so that each person's
 * activity is individually traceable in the audit log (no shared accounts).
 *
 *   node scripts/personas.mjs            insert anything that is missing
 *   node scripts/personas.mjs --print    only print the login table
 *
 * New accounts are created with `ON CONFLICT DO NOTHING`, so an existing
 * account — and its password — is never touched.
 */
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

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

/** Every account in the system — one named individual per login. */
const PERSONAS = [
  { email: "admin@optimaenergyresources.com", username: "admin", password: "Optima#Admin2026", name: "Optima Administrator", role: "SUPER_ADMIN", dept: null, title: "System Administrator" },
  { email: "manager@optimaenergyresources.com", username: "manager", password: "Optima#Manager2026", name: "Operations Manager", role: "MANAGER", dept: null, title: "Operations Manager" },
  { email: "trading.admin@optimaenergyresources.com", username: "trading.admin", password: "Optima#Staff2026", name: "Trading Supervisor", role: "DEPARTMENT_ADMIN", dept: "TRD", title: "Trading Supervisor" },
  { email: "j.okonkwo@optimaenergyresources.com", username: "j.okonkwo", password: "Optima!Okonkwo26", name: "Adaeze Okonkwo", role: "STAFF", dept: "OPS", title: "Documentation Officer" },
  { email: "t.balogun@optimaenergyresources.com", username: "t.balogun", password: "Optima!Balogun26", name: "Tunde Balogun", role: "STAFF", dept: "ACC", title: "Accounts Officer" },
  { email: "c.eze@optimaenergyresources.com", username: "c.eze", password: "Optima!Eze26", name: "Chinedu Eze", role: "STAFF", dept: "COM", title: "Commercial Officer" },
  { email: "f.bello@optimaenergyresources.com", username: "f.bello", password: "Optima!Bello26", name: "Fatima Bello", role: "STAFF", dept: "HSE", title: "HSE & Compliance Officer" },
  { email: "g.adeyemi@optimaenergyresources.com", username: "g.adeyemi", password: "Optima!Adeyemi26", name: "Grace Adeyemi", role: "STAFF", dept: "HR", title: "Human Resources Officer" },
  { email: "i.sule@optimaenergyresources.com", username: "i.sule", password: "Optima!Sule26", name: "Ibrahim Sule", role: "STAFF", dept: "ADM", title: "Admin Officer" },
  { email: "p.obi@optimaenergyresources.com", username: "p.obi", password: "Optima!Obi26", name: "Peter Obi", role: "STAFF", dept: "MNT", title: "Maintenance Technician" },
  { email: "n.umeh@optimaenergyresources.com", username: "n.umeh", password: "Optima!Umeh26", name: "Ngozi Umeh", role: "STAFF", dept: "LAB", title: "Laboratory Analyst" },
];

const DEPTS = [
  { name: "Trading & Supply", code: "TRD" },
  { name: "Operations", code: "OPS" },
  { name: "Account", code: "ACC" },
  { name: "Commercial", code: "COM" },
  { name: "HSE & Compliance", code: "HSE" },
  { name: "Human Resources", code: "HR" },
  { name: "Admin", code: "ADM" },
  { name: "Maintenance & Technical", code: "MNT" },
  { name: "Laboratory", code: "LAB" },
];

const ROLE_LABEL = {
  SUPER_ADMIN: "Super Admin",
  MANAGER: "Manager",
  DEPARTMENT_ADMIN: "Dept Admin",
  STAFF: "Staff",
};

function printTable() {
  const byDept = (code) => DEPTS.find((d) => d.code === code)?.name ?? "—";
  console.log("\n  ROLE         DEPARTMENT               EMAIL                                       USERNAME          PASSWORD");
  console.log("  " + "-".repeat(140));
  for (const p of PERSONAS) {
    console.log(
      `  ${(ROLE_LABEL[p.role] ?? p.role).padEnd(12)} ${byDept(p.dept).padEnd(24)} ${p.email.padEnd(41)} ${p.username.padEnd(17)} ${p.password}`,
    );
  }
  console.log("");
}

async function main() {
  await loadEnv();
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set.");
    process.exit(1);
  }

  printTable();

  if (process.argv.includes("--print")) return;

  const { Client } = await import("pg");
  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();

  let created = 0;
  try {
    const deptIds = {};
    for (const d of DEPTS) {
      const r = await client.query(
        `INSERT INTO departments (name, code) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET code = EXCLUDED.code
         RETURNING id`,
        [d.name, d.code],
      );
      deptIds[d.code] = r.rows[0].id;
    }

    const adminRow = await client.query(
      `SELECT id FROM users WHERE role = 'SUPER_ADMIN' ORDER BY created_at LIMIT 1`,
    );
    const adminId = adminRow.rows[0]?.id ?? null;

    for (const p of PERSONAS) {
      const hash = await hashPassword(p.password);
      const r = await client.query(
        `INSERT INTO users (email, username, name, password_hash, role, department_id,
                            job_title, is_active, must_change_password, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, FALSE, $8)
         ON CONFLICT (email) DO NOTHING
         RETURNING id`,
        [
          p.email.toLowerCase(),
          p.username,
          p.name,
          hash,
          p.role,
          p.dept ? deptIds[p.dept] : null,
          p.title,
          adminId,
        ],
      );
      if (r.rows.length) {
        created++;
        console.log(`  + ${ROLE_LABEL[p.role].padEnd(12)} ${p.username.padEnd(16)} ${p.email}`);
      }
    }

    const total = await client.query(`SELECT count(*)::int AS c FROM users`);
    console.log(
      `\n  ${created} account(s) created · ${total.rows[0].c} login(s) now exist.\n`,
    );
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
