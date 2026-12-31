# Optima Energy Resources — Document Management & e-Filing System

A secure, department-scoped e-filing system that replaces Optima Energy Resources'
physical archive (shelved AGO/PMS binders) with a searchable, year-filtered,
role-based digital repository.

**Live target:** <https://optimaenergy.vercel.app>
**Brand colours:** sampled from the supplied logo — `#FF9C08` (orange), `#000000` (black), `#FFFFFF` (white)

---

## 1. What it does

| Capability | Detail |
| --- | --- |
| **E-filing** | Upload a file with metadata; the system assigns a reference `OPT/{DEPT}/{TYPE}/{YYYY}/{NNNN}` (e.g. `OPT/OPS/WAYBILL/2026/0001`) |
| **YEAR filtering** | Every list page — dashboard, documents, audit — filters by filing year, plus the years that actually hold data |
| **Products** | **AGO — Automotive Gas Oil (diesel)**, **PMS — Premium Motor Spirit (petrol)**, DPK, Jet A-1, Other — full names shown everywhere |
| **Document types** | Waybill, Stock Report, Supplier Lease, Invoice, Receipt, LPO, Delivery Note, Agreement, Correspondence, Regulatory, Financial, HR, Other — derived from the archive footage in the supplied video |
| **Departments** | Trading & Supply, Operations, **Account** (was Finance), Commercial, HSE & Compliance, Human Resources, **Admin**, **Maintenance & Technical**, **Laboratory** (seeded; Managers can add more) |
| **Access level** | Per document: **View only** (opens in the browser, download refused) or **View & download** — enforced server-side on every request |
| **Notifications** | In-app messaging: Managers / Dept Admins send to one or more departments (or broadcast to all); the **bell icon** shows an unread badge with a latest-messages dropdown and a *View all* link; full feed + compose on `/notifications` |
| **Pagination** | Document lists show **15 rows per page** with page controls (filters and year selection are preserved across pages) |
| **Usernames** | Every account has a unique username (email local-part, numbered on collision) — sign in with **email or username**; staff ship with individually generated passwords (`npm.cmd run staff:credentials`) |
| **Recycle Bin** | Deleted records stay restorable for **30 days**, then auto-move to the permanent **Archive** (Super Admin only). Nothing is ever destroyed; both support one-click restore |
| **RBAC** | 4 roles, enforced in the data layer — not just the UI. Staff edit own-dept docs; Dept Admins edit/delete own dept; Manager & Super Admin edit/delete everywhere |
| **Audit log** | Append-only; a database trigger blocks `UPDATE`/`DELETE` |
| **Email** | Branded HTML notifications over Hostinger SMTP |
| **Storage** | Pluggable: Postgres `BYTEA` (default, zero-config) or Vercel Blob |
| **UI** | Colourful gradient cards, Framer Motion page/stagger animations and a 7-caption rolling header effect (all respect reduced-motion) |
| **Branding & sharing** | Company logo drives the browser favicon (`favicon.ico` + 32/64/apple/maskable PNGs) and the 1200×630 link-preview card (`og.png`) that WhatsApp, iMessage, Slack and Teams show when `optimaenergy.vercel.app` is shared |

---

## 2. Roles & permissions

| Capability | Staff | Dept Admin | Manager | Super Admin |
| --- | :-: | :-: | :-: | :-: |
| View/file/download documents in **own department** | ✅ | ✅ | ✅ | ✅ |
| View documents in **all departments** | — | — | ✅ | ✅ |
| Edit documents (own dept) | ✅ | ✅ | ✅ | ✅ |
| Delete documents (own dept) → Recycle Bin | — | ✅ | ✅ | ✅ |
| Restore from the Recycle Bin | — | ✅ | ✅ | ✅ |
| Restore from the permanent Archive | — | — | — | ✅ |
| Create departments | — | — | ✅ | ✅ |
| Create users | — | own dept | ✅ | ✅ |
| Reset passwords | own account | Staff in own dept | ✅ | ✅ |
| Send notifications (own dept / chosen depts / all) | — | own dept | ✅ | ✅ |
| Read audit log | — | — | ✅ | ✅ |
| System settings | — | — | — | ✅ |

**View-only records:** the uploader and anyone with delete rights (Dept Admin+)
can still download them; everyone else with access can only open them in the
browser (`?disposition=inline`). The gate lives in
`canDownloadDocument()` + the download route, so a shared URL cannot bypass it.

> **Department scoping is enforced in the data layer** (`departmentScope` /
> `assertDepartmentAccess` in `src/lib/rbac.ts`), so hiding a link in the UI is
> never the only thing standing between a user and another department's records.

Requirements encoded in `src/lib/brand.ts`:
- `GLOBAL_ROLES = ["SUPER_ADMIN", "MANAGER"]` → *"the Manager and Super Admin can see all departments"*.
- `ADMIN_ROLES = ["SUPER_ADMIN", "MANAGER"]` → only they create departments and login profiles.
- The Manager sets the password directly when provisioning an account.

---

## 3. Tech stack

- **Next.js 15** (App Router) + **TypeScript** + **Tailwind CSS**
- **Neon Postgres** via `@neondatabase/serverless` (HTTP driver — no pool to exhaust on Vercel)
- **Sessions**: opaque 32-byte token, SHA-256 hashed at rest, JWT-signed `httpOnly` cookie, idle + absolute expiry, revocable, CSRF double-submit
- **bcryptjs** (cost 12) · **zod** validation · **jose** JWT · **nodemailer** SMTP
- **Rate limiting**: Postgres-backed sliding window (survives cold starts)
- **Audit**: append-only table; `BEFORE UPDATE/DELETE` trigger raises an exception

---

## 4. Project structure

```
dms/
├── migrations/001_init.sql      # schema, indexes, append-only audit trigger
├── scripts/
│   ├── migrate.mjs              # idempotent migration runner
│   ├── seed.mjs                 # Super Admin + departments + demo documents
│   ├── reset.mjs                # drop schema → migrate → seed (needs --yes)
│   ├── cleanup.mjs              # remove smoke-test artefacts
│   └── smoke.mjs                # 78-check end-to-end verification
├── src/
│   ├── lib/                     # auth, rbac, db, mail, storage, audit, documents, security
│   ├── components/              # UI kit, sidebar, filters, dialogs, toasts
│   └── app/
│       ├── login/               # sign-in (brand black/orange panel)
│       ├── (app)/               # dashboard, documents, notifications, departments, users, audit, settings
│       └── api/                 # auth, users, departments, documents(+download), notifications, health
└── public/                      # logo.jpeg, icon.png, favicons
```

---

## 5. Local development

```powershell
cd dms
npm.cmd install            # npm.ps1 is blocked by PowerShell execution policy
cp .env.example .env.local # then fill in the values (see §6)

npm.cmd run db:migrate     # apply migrations to Neon
npm.cmd run db:seed        # create the Super Admin + demo data

npm.cmd run dev            # http://localhost:3000
```

### Seeded logins

Sign in with your **email address or your username** (the short handle shown
next to each account on the Users page).

**Every person has their own login** — one named account per department, so the
audit log attributes every view, upload, edit and download to an individual
(no shared accounts, no way to pass work around).

| Role | Department | Email | Username | Password |
| --- | --- | --- | --- | --- |
| Super Admin | — | `admin@optimaenergyresources.com` | `admin` | `Optima#Admin2026` |
| Manager | — | `manager@optimaenergyresources.com` | `manager` | `Optima#Manager2026` |
| Dept Admin | Trading & Supply | `trading.admin@optimaenergyresources.com` | `trading.admin` | `Optima#Staff2026` |
| Staff | Operations | `j.okonkwo@optimaenergyresources.com` | `j.okonkwo` | `Optima!Okonkwo26` |
| Staff | Account | `t.balogun@optimaenergyresources.com` | `t.balogun` | `Optima!Balogun26` |
| Staff | Commercial | `c.eze@optimaenergyresources.com` | `c.eze` | `Optima!Eze26` |
| Staff | HSE & Compliance | `f.bello@optimaenergyresources.com` | `f.bello` | `Optima!Bello26` |
| Staff | Human Resources | `g.adeyemi@optimaenergyresources.com` | `g.adeyemi` | `Optima!Adeyemi26` |
| Staff | Admin | `i.sule@optimaenergyresources.com` | `i.sule` | `Optima!Sule26` |
| Staff | Maintenance & Technical | `p.obi@optimaenergyresources.com` | `p.obi` | `Optima!Obi26` |
| Staff | Laboratory | `n.umeh@optimaenergyresources.com` | `n.umeh` | `Optima!Umeh26` |

> **Adding more people.** Every department can hold as many individuals as you
> need — create them in **Users → New user** (username and password are
> generated uniquely for each) or run `npm.cmd run personas` to re-print this
> table. `npm.cmd run staff:credentials` rotates every STAFF password.

> **Demo logins work out of the box** — the seeded personas ship with
> `must_change_password = FALSE` so every role can be explored immediately.
> In production, provisioning still forces a password change on first login,
> and you should rotate every seeded password.

### Database commands

| Command | Purpose |
| --- | --- |
| `npm.cmd run db:migrate` | Apply pending `migrations/*.sql` (idempotent) |
| `npm.cmd run db:seed` | Seed Super Admin, departments, demo AGO/PMS documents (`--force` to re-run) |
| `npm.cmd run db:reset -- --yes` | **Destructive.** Drop schema → migrate → seed |
| `npm.cmd run db:clean` | Remove smoke-test departments/users and unlock locked accounts |
| `npm.cmd run staff:credentials` | Generate unique username + password for every staff account (prints a table) |
| `npm.cmd run personas` | Print all 11 logins; create any missing one-per-department accounts (`--print` to only print) |
| `npm.cmd run brand:assets` | Rebuild favicon.ico, tab/apple icons and the 1200×630 `og.png` social card from the company logo (needs `sharp`) |
| `npm.cmd run verify` | Run the 78-check end-to-end suite against `localhost:3000` |

---

## 6. Environment variables

Copy `.env.example` → `.env.local`, then set the **same values** in
Vercel → Project → Settings → Environment Variables.

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | ✅ | Neon **pooled** connection string with `sslmode=require` |
| `SESSION_SECRET` | ✅ | 48 random bytes, base64url: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `SMTP_HOST` | ✅ | `smtp.hostinger.com` |
| `SMTP_PORT` | ✅ | `465` |
| `SMTP_SECURE` | ✅ | `true` |
| `SMTP_USER` | ✅ | Your Hostinger mailbox address |
| `SMTP_PASS` | ✅ | That mailbox's password (see §7) |
| `SMTP_FROM` | ✅ | `Optima Energy Resources <noreply@yourdomain.com>` |
| `NEXT_PUBLIC_APP_URL` | ✅ | `https://optimaenergy.vercel.app` |
| `STORAGE_DRIVER` | — | `postgres` (default) or `blob` |
| `BLOB_READ_WRITE_TOKEN` | if `blob` | Vercel Blob read/write token |
| `SESSION_TTL_HOURS` | — | default `12` |
| `SESSION_IDLE_MINUTES` | — | default `120` |
| `MAX_UPLOAD_MB` | — | default `25` |
| `LOGIN_MAX_ATTEMPTS` | — | default `5` |
| `LOGIN_LOCK_MINUTES` | — | default `15` |
| `CRON_SECRET` | — | Bearer token for `/api/cron/purge` (daily Recycle-Bin → Archive sweep at 03:17 UTC, defined in `vercel.json`). The Recycle Bin page also sweeps opportunistically, so records never wait longer than a day |

> `.env.local` is git-ignored. **Never** commit real credentials.

---

## 7. Hostinger SMTP setup

Hostinger is used **only for email** — the application itself runs on Vercel.

1. **hPanel → Emails → Create a mailbox**, e.g. `noreply@yourdomain.com`.
   Set a strong password — this is `SMTP_PASS`.
2. Confirm the DNS records Hostinger shows (they are usually auto-configured:
   SPF, DKIM, DMARC). Without SPF/DKIM, Gmail/Outlook will mark the mail spam.
3. Connection details:
   ```
   Host:     smtp.hostinger.com
   Port:     465
   Security: SSL/TLS (SMTP_SECURE=true)
   Auth:     the full mailbox address + its password
   ```
4. Put them in `.env.local` locally and in Vercel's environment variables.
5. Verify connectivity:
   ```powershell
   Test-NetConnection smtp.hostinger.com -Port 465
   ```

**Notifications sent** (branded HTML, `src/lib/mail.ts`):
account invitation · temporary password · password changed · password reset ·
document filed (to everyone in the department) · document deleted ·
account disabled / re-enabled.

If SMTP credentials are missing or invalid the app still works — mail failures
are logged (`[mail] send failed`) and never break a request.

---

## 8. Deploying to Vercel

Vercel team: **`optima-b0af`** (id `team_e3QWvX8BYEm3oMVcVZLTiDXq`, <https://vercel.com/optima-b0af>)
GitHub repo: **<https://github.com/glorino/optimaenergy-dms>**
Production domain: **`optimaenergy.vercel.app`**

### 8.1 Push the project to Git (done — repo exists)

```powershell
cd dms
git remote -v      # origin → https://github.com/glorino/optimaenergy-dms.git
git add .
git commit -m "Optima Energy Resources DMS"
git push origin main     # code is on GitHub; production is released with §8.4
```

`.gitignore` excludes `node_modules`, `.next`, `.env*`, `.vercel` and `*.log`
(`.env.example` **is** committed as the safe template).

### 8.2 Link / import into Vercel (done)

```powershell
vercel link --yes --scope team_e3QWvX8BYEm3oMVcVZLTiDXq --project optimaenergy
```

The project already owns the `optimaenergy.vercel.app` domain.

> **Auto-deploy is not connected yet.** The Vercel account has no GitHub login
> method, so `vercel git connect` fails — either connect GitHub at
> <https://vercel.com/settings/account/login-methods> (then pushes to `main`
> deploy production), or release manually with §8.4.

### 8.3 Environment variables (set)

All values from §6 are configured in the project's **production** environment,
including **`CRON_SECRET`**. The daily purge cron
(`/api/cron/purge` at `17 3 * * *` UTC) is registered in `vercel.json`
(Vercel Hobby allows one run per day).

> `SMTP_PASS` is still a placeholder — email notifications are skipped until
> real Hostinger credentials are added (§7).

### 8.4 Deploy (manual release — done)

Production is built and released from `main` with the Vercel CLI:

```powershell
cd dms
& "C:\Users\glori\AppData\Roaming\npm\vercel.cmd" deploy --prod --yes --token <VERCEL_TOKEN>
```

Migrations and seed data were applied to the Neon database with:

```powershell
npm.cmd run db:migrate   # applies migrations/*.sql (idempotent)
npm.cmd run db:seed      # demo departments, users and AGO/PMS documents
```

### 8.5 Domain (done)

`optimaenergy.vercel.app` is attached to the project as a project domain, so
it **follows every production deployment** (TLS is provisioned automatically).

### 8.6 Post-deploy checks (last run: all green)

```powershell
Invoke-WebRequest https://optimaenergy.vercel.app/api/health
```
→ `{"status":"ok","service":"optima-dms",…}`

Verified on production: Super Admin login · manager login · dept-admin login ·
both staff logins **by email and by username** (8 sign-ins total) · dashboard ·
documents with **15-row pagination** · Recycle Bin · Archive · departments ·
users · audit log · notifications feed + bell unread badge ·
file download (`attachment`) and inline view (`?view=1`).

---

## 9. File storage

Vercel's filesystem is **ephemeral** — writes to `/tmp` vanish between
invocations — so bytes never touch the container.

| Driver | Behaviour | When |
| --- | --- | --- |
| `postgres` *(default)* | Bytes stored in `document_files.content` (`BYTEA`) | Zero-config; fine for typical office documents |
| `blob` | Bytes stored in Vercel Blob; the row keeps the key + URL | Recommended once files get large or numerous |

Set `STORAGE_DRIVER=blob` and `BLOB_READ_WRITE_TOKEN` (Vercel → Storage →
Blob → connect to the project). The token is read at request time, so you can
switch drivers **without a redeploy of code** — only re-upload existing files.

The selection is recorded per document (`storage_driver`), so a document filed
under the old driver still downloads correctly after you switch.

---

## 10. Security model

- **Authentication** — opaque 32-byte session token; only its SHA-256 hash is
  stored, so a database leak cannot be replayed as a session. Cookies are
  `httpOnly`, `Secure`, `SameSite=Lax`, and signed with JWT (`jose`).
- **Expiry** — idle timeout (default 120 min) *and* absolute lifetime (12 h);
  `DELETE /api/auth/logout` revokes server-side immediately.
- **Password policy** — 10+ characters with upper, lower, digit and symbol;
  bcrypt cost 12.
- **Lockout** — 5 failed attempts locks the account for 15 minutes (tunable).
  Login responses never reveal whether an address exists.
- **CSRF** — double-submit token on state-changing requests.
- **Rate limiting** — Postgres-backed sliding window on login, password change
  and upload; survives serverless cold starts.
- **RBAC** — capabilities declared per role; department scope applied in SQL.
- **Audit** — every privileged action records actor, IP, user agent and a
  human-readable summary. The table is append-only at the database level.
- **Headers** — `X-Frame-Options: DENY`, `nosniff`, HSTS, referrer policy,
  permissions policy (set in `next.config.mjs`).
- **Uploads** — MIME allow-list (PDF, images, Office, CSV, TXT, ZIP), size cap,
  SHA-256 recorded, random object keys, `nosniff` + `no-store` on download.
- **Download** — re-authorises on *every* request; a shared URL cannot bypass
  department scoping.

---

## 11. Verification

```powershell
npm.cmd run build        # must compile clean
npm.cmd run start        # serves the production build on :3000
# in a second terminal:
npm.cmd run verify       # 78 end-to-end checks against the running server
```

The suite covers: health · unauthenticated rejection · bad credentials ·
lockout · Super Admin cross-department visibility · year filter · staff
department isolation (and that staff are refused departments/users/audit) ·
password reset → forced change · department/user provisioning rules ·
**upload → download byte-for-byte round trip** · anonymous download refusal ·
Manager global visibility · **view-only upload → inline view allowed, download
refused (403)** · **delete → Recycle Bin listing → restore → back in the
listing** · staff blocked from Recycle Bin/Archive · Super Admin can open both ·
logout revocation · **notifications** (send to a department, targeted vs
broadcast visibility, unread counts, mark-all-read, staff cannot send) ·
**pagination** (15 rows on page 1, remainder on page 2) · **username logins**
(sign in as staff by username, unique usernames on user creation).

It cleans up after itself (`scripts/cleanup.mjs`), so the seeded demo data
stays presentable.

---

## 12. Reference format

```
OPT / {DEPT} / {TYPE} / {YYYY} / {NNNN}
 └─   └─ OPS, TRD, ACC, ADM, MNT, LAB, …    └─ sequence, zero-padded
      └─ WAYBILL, STOCK_REPORT, …            └─ filing year
```

Example: `OPT/OPS/WAYBILL/2026/0001`

---

© {year} Optima Energy Resources. All rights reserved.
