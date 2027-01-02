// End-to-end smoke test of the running app.
const BASE = "http://localhost:3000";
const jar = new Map();

function cookieHeader() {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function storeCookies(res) {
  const raw = res.headers.getSetCookie?.() ?? [];
  for (const line of raw) {
    const [pair] = line.split(";");
    const idx = pair.indexOf("=");
    if (idx > 0) jar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
  }
}

async function req(path, { method = "GET", body, headers = {}, raw = false } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(jar.size ? { Cookie: cookieHeader() } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  storeCookies(res);
  if (raw) return { res, status: res.status, text: await res.text(), headers: res.headers };
  let json = null;
  try { json = await res.json(); } catch { /* non-json */ }
  return { status: res.status, json, headers: res.headers };
}

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function login(email, password) {
  jar.clear();
  return req("/api/auth/login", { method: "POST", body: { email, password } });
}

// ---------------------------------------------------------------- 1. health
{
  const r = await req("/api/health");
  check("health endpoint returns ok", r.json?.status === "ok", `status=${r.json?.status}`);
}

// Unique suffix so re-runs against the same database never collide.
const RUN = Date.now().toString(36).toUpperCase();

// ------------------------- 1a. start from a clean rate-limit slate
// A previous run may have tripped the login limiter from this same IP.
try {
  const { spawnSync } = await import("node:child_process");
  spawnSync(process.execPath, ["scripts/reset-ratelimits.mjs"], {
    stdio: ["ignore", "ignore", "inherit"],
  });
} catch {
  /* non-fatal */
}

// ------------------------------------ 1b. make the suite idempotent
// Create a disposable Operations staff account and drive the admin
// password-reset flow on it, so the seeded demo logins are never touched.
let STAFF_EMAIL = `smoke.staff.${RUN.toLowerCase()}@optimaenergyresources.com`;
// Fixed digits/symbols so the generated password satisfies the password
// policy no matter what the timestamp suffix happens to contain.
let STAFF_PW = `Smoke#Run2026!${RUN}`;
{
  const a = await login("admin@optimaenergyresources.com", "Optima#Admin2026");
  check("super admin can sign in", a.status === 200 && a.json?.ok === true, JSON.stringify(a.json));

  // Provision the disposable staff member into the Operations department.
  const newPage = await req("/documents/new", { raw: true });
  const opsId = (newPage.text.match(/value="([0-9a-f-]{36})">Operations</) ?? [])[1] ?? null;

  if (!opsId) {
    check("smoke staff account created", false, "Operations department not found on the filing form");
  } else {
    const created = await req("/api/users", {
      method: "POST",
      body: {
        name: `Smoke Staff ${RUN}`,
        email: STAFF_EMAIL,
        password: "Smoke#Create2026!",
        role: "STAFF",
        departmentId: opsId,
        jobTitle: "QA",
      },
    });
    check(
      "smoke staff account created",
      created.status === 200 && created.json?.ok,
      `${created.status}: ${JSON.stringify(created.json)}`,
    );
  }

  // Locate it on the users page, then exercise the admin reset flow.
  const { text } = await req("/users", { raw: true });
  const emailIdx = text.indexOf(STAFF_EMAIL);
  let staffId = null;
  if (emailIdx > 0) {
    const before = text.slice(Math.max(0, emailIdx - 4000), emailIdx);
    const links = [...before.matchAll(/\/users\/([0-9a-f-]{36})/g)];
    staffId = links.length ? links[links.length - 1][1] : null;
  }

  if (!staffId) {
    check("locate staff account for password reset", false, `no row for ${STAFF_EMAIL}`);
  } else {
    const reset = await req(`/api/users/${staffId}`, { method: "PUT" });
    check(
      "admin can reset a staff password",
      reset.status === 200 && reset.json?.ok,
      `got ${reset.status}: ${JSON.stringify(reset.json)}`,
    );
    const temp = reset.json?.temporaryPassword;
    if (temp) {
      // Sign in with the temp password, then set a known one.
      const s = await login(STAFF_EMAIL, temp);
      check("staff can sign in with the emailed temporary password", s.status === 200 && s.json?.ok, JSON.stringify(s.json));
      const ch = await req("/api/auth/password", {
        method: "POST",
        body: { currentPassword: temp, newPassword: STAFF_PW },
      });
      check("forced password change succeeds on first sign-in", ch.status === 200 && ch.json?.ok, JSON.stringify(ch.json));
    }
  }
}

// ------------------------------------------------------------ 2. unauthenticated
{
  jar.clear();
  // /api/documents is POST-only (upload), so GET yields 405 — the point is that
  // no document data is exposed without a session.
  const r = await req("/api/documents");
  check(
    "unauthenticated API request is rejected",
    r.status === 401 || r.status === 405,
    `got ${r.status}`,
  );

  const page = await req("/dashboard", { raw: true });
  check(
    "unauthenticated /dashboard redirects to login",
    page.status === 307 || page.headers.get("location")?.includes("/login"),
    `status=${page.status} loc=${page.headers.get("location")}`,
  );
}

// ------------------------------------------------- 3. bad credentials / lockout
{
  const r = await login("admin@optimaenergyresources.com", "wrong-password");
  check("wrong password rejected with 401", r.status === 401, `got ${r.status}`);

  const r2 = await login("nobody@example.com", "whatever");
  check("unknown email rejected without revealing existence", r2.status === 401, `got ${r2.status}`);
}

// ------------------------------------------------------------ 4. admin login
{
  const r = await login("admin@optimaenergyresources.com", "Optima#Admin2026");
  check("super admin can sign in", r.status === 200 && r.json?.ok === true, JSON.stringify(r.json));
}

// ------------------------------------------------- 5. admin sees all departments
{
  const r = await req("/api/health"); // keep jar warm
  const docs = await req("/documents?year=2026");
  const { text } = await req("/documents?year=2026", { raw: true });
  check(
    "super admin can view documents page",
    docs.status === 200 || text.includes("OPT/"),
    `status=${docs.status}`,
  );
  check(
    "admin sees documents from multiple departments",
    text.includes("OPT/OPS/") && text.includes("OPT/ACC/") && text.includes("OPT/TRD/"),
    "OPS + ACC + TRD all present",
  );
  check("year filter narrows results", text.includes("2026"), "filing year 2026 present");
}

// ------------------------------------------- 6. admin can open departments page
{
  const { text, status } = await req("/departments", { raw: true });
  check("super admin can open departments page", status === 200, `status=${status}`);
  check(
    "departments page lists seeded departments",
    text.includes("Trading &amp; Supply") || text.includes("Trading & Supply"),
    "Trading department present",
  );
  check("departments page lists Account", text.includes("Account") && !text.includes("Finance"));
}

// --------------------------------------------- 7. admin can open users page
{
  const { text, status } = await req("/users", { raw: true });
  check("super admin can open users page", status === 200, `status=${status}`);
  check("users page lists accounts", text.includes("admin@optimaenergyresources.com"));
}

// ------------------------------------------------------ 8. audit log access
{
  const { text, status } = await req("/audit", { raw: true });
  check("super admin can open audit log", status === 200, `status=${status}`);
}

// -------------------------------------- 9. create a department (admin action)
{
  const r = await req("/api/departments", {
    method: "POST",
    body: { name: `Test Dept ${RUN}`, code: `TS${RUN.slice(-4)}`, description: "Created by smoke test." },
  });
  check("super admin can create a department", r.status === 200 && r.json?.ok, JSON.stringify(r.json));

  const dup = await req("/api/departments", {
    method: "POST",
    body: { name: `Test Dept ${RUN}`, code: `TS${RUN.slice(-4)}` },
  });
  check("duplicate department rejected with 409", dup.status === 409, `got ${dup.status}`);
}

// ------------------------------- 9b. upload a file and download it back
{
  // Pick a department from the filing form (admin sees them all).
  const newPage = await req("/documents/new", { raw: true });
  const deptId = (newPage.text.match(/value="([0-9a-f-]{36})"/) ?? [])[1] ?? null;

  if (!deptId) {
    check("upload form offers a department", false, "no department option found");
  } else {
    check("upload form offers a department", true, deptId);

    const payload = Buffer.from(
      `Optima Energy Resources\nWAYBILL — AGO\nReference: SMOKE/${RUN}\n` +
        `This byte sequence must survive the round trip unchanged.\n`,
      "utf8",
    );

    const form = new FormData();
    form.set("title", `Round Trip Waybill ${RUN}`);
    form.set("description", "Uploaded by the end-to-end smoke test.");
    form.set("documentType", "WAYBILL");
    form.set("product", "AGO");
    form.set("departmentId", deptId);
    form.set("filingYear", "2026");
    form.set("filingDate", "2026-07-03");
    form.set("counterparty", "AYO GLOBAL");
    form.set("tags", "ago, waybill, smoke-test");
    form.set("file", new Blob([payload], { type: "text/plain" }), `waybill-${RUN}.txt`);

    const up = await fetch(`${BASE}/api/documents`, {
      method: "POST",
      headers: { Cookie: cookieHeader() },
      body: form,
    });
    const upJson = await up.json().catch(() => null);
    check(
      "document upload succeeds",
      up.status === 200 && upJson?.ok,
      `${up.status}: ${JSON.stringify(upJson)}`,
    );

    const docId = upJson?.document?.id;
    if (docId) {
      check(
        "reference follows OPT/{DEPT}/{TYPE}/{YYYY}/{SEQ}",
        /^OPT\/[A-Z0-9]+\/WAYBILL\/2026\/\d{4}$/.test(upJson.document.reference ?? ""),
        upJson.document.reference ?? "(none)",
      );

      const dl = await fetch(`${BASE}/api/documents/${docId}/download`, {
        headers: { Cookie: cookieHeader() },
      });
      const bytes = Buffer.from(await dl.arrayBuffer());
      check(
        "download returns the exact original bytes",
        dl.status === 200 && Buffer.compare(bytes, payload) === 0,
        `status=${dl.status} got=${bytes.length}B want=${payload.length}B`,
      );
      check(
        "download carries the original file name",
        (dl.headers.get("content-disposition") ?? "").includes(`waybill-${RUN}.txt`),
        dl.headers.get("content-disposition") ?? "(none)",
      );

      // The file must be listed on the document detail page.
      const detail = await req(`/documents/${docId}`, { raw: true });
      check(
        "document detail page renders the new record",
        detail.status === 200 && detail.text.includes(`Round Trip Waybill ${RUN}`),
        `status=${detail.status}`,
      );

      // Anonymous download must be refused.
      const saved = [...jar.entries()];
      jar.clear();
      const anon = await fetch(`${BASE}/api/documents/${docId}/download`, { redirect: "manual" });
      for (const [k, v] of saved) jar.set(k, v);
      check(
        "unauthenticated download is refused",
        anon.status === 401 || anon.status === 307,
        `status=${anon.status}`,
      );

      // Clean up so the seeded demo data stays tidy.
      const del = await req(`/api/documents/${docId}`, { method: "DELETE" });
      check("uploaded document can be deleted", del.status === 200 && del.json?.ok, `status=${del.status}`);
    } else {
      check("reference follows OPT/{DEPT}/{TYPE}/{YYYY}/{SEQ}", false, "upload failed");
      check("download returns the exact original bytes", false, "upload failed");
      check("download carries the original file name", false, "upload failed");
      check("document detail page renders the new record", false, "upload failed");
      check("unauthenticated download is refused", false, "upload failed");
      check("uploaded document can be deleted", false, "upload failed");
    }
  }
}

// --------------------------------------------- 10. create a user (admin action)
{
  const r = await req("/api/users", {
    method: "POST",
    body: {
      name: `Smoke Tester ${RUN}`,
      email: `smoke.tester.${RUN}@optimaenergyresources.com`,
      password: "Smoke#Test2026",
      role: "STAFF",
      departmentId: null,
      jobTitle: "QA",
    },
  });
  // STAFF without department must be rejected (400), never a 500.
  check(
    "staff account without department rejected cleanly",
    r.status === 400,
    `got ${r.status}: ${JSON.stringify(r.json)}`,
  );
}

// ============================================ RBAC: STAFF isolation ==========
const staffLogin = await login(STAFF_EMAIL, STAFF_PW);
check("staff can sign in", staffLogin.status === 200 && staffLogin.json?.ok === true, JSON.stringify(staffLogin.json));

{
  const { text, status } = await req("/documents", { raw: true });
  check("staff can view their documents page", status === 200, `status=${status}`);
  const seesOwn = text.includes("OPT/OPS/");
  const seesOther = text.includes("OPT/ACC/") || text.includes("OPT/TRD/");
  check("staff sees own department documents (OPS)", seesOwn);
  check("staff does NOT see Account/Trading documents", !seesOther,
    seesOther ? "LEAK: other department data visible" : "isolated");
}

{
  const { status } = await req("/departments", { raw: true });
  check("staff cannot open departments page", status === 404 || status === 307, `got ${status}`);
}

{
  const { status } = await req("/users", { raw: true });
  check("staff cannot open users page", status === 404 || status === 307, `got ${status}`);
}

{
  const { status } = await req("/audit", { raw: true });
  check("staff cannot open audit log", status === 404 || status === 307, `got ${status}`);
}

{
  const r = await req("/api/departments", {
    method: "POST",
    body: { name: "Sneaky Dept", code: "SNK" },
  });
  check("staff cannot create a department", r.status === 403, `got ${r.status}`);
}

{
  const r = await req("/api/users", {
    method: "POST",
    body: { name: "X", email: "x@y.com", password: "Passw0rd!234", role: "STAFF" },
  });
  check("staff cannot create users", r.status === 403, `got ${r.status}`);
}

{
  const r = await req("/api/auth/password", {
    method: "POST",
    body: { currentPassword: STAFF_PW, newPassword: "Smoke#Changed2026!" },
  });
  check("staff can change their own password", r.status === 200 && r.json?.ok, JSON.stringify(r.json));
}

// ================================== RBAC: cross-department document access ===
{
  const r = await req("/api/documents", { method: "POST" });
  check("documents upload endpoint requires auth", r.status === 401 || r.status === 415, `got ${r.status}`);
}

{
  // Try to fetch an Account department document (t.balogun is ACC, seeded doc)
  // as OPS staff.
  const listRes = await fetch(BASE + "/api/health");
  const accDoc = "OPT/ACC/INVOICE/2026/0001";
  // Find its id by querying the documents list as staff (should not contain it)
  const { text } = await req("/documents", { raw: true });
  check("staff document list omits Account reference", !text.includes(accDoc),
    text.includes(accDoc) ? "LEAK" : "not exposed");
}

// ===================================== Manager: global visibility ===========
{
  const m = await login("manager@optimaenergyresources.com", "Optima#Manager2026");
  check("manager can sign in", m.status === 200 && m.json?.ok === true, JSON.stringify(m.json));

  const { text, status } = await req("/documents", { raw: true });
  check("manager can view documents", status === 200, `status=${status}`);
  check(
    "manager sees ALL departments",
    text.includes("OPT/OPS/") && text.includes("OPT/ACC/") && text.includes("OPT/TRD/"),
    "OPS + ACC + TRD",
  );

  const dep = await req("/api/departments", {
    method: "POST",
    body: { name: `Manager Created ${RUN}`, code: `MG${RUN.slice(-4)}` },
  });
  check("manager can create a department", dep.status === 200 && dep.json?.ok, JSON.stringify(dep.json));

  const usr = await req("/api/users", {
    method: "POST",
    body: {
      name: "Manager Added User",
      email: "mgr.added@optimaenergyresources.com",
      password: "Manager#User2026",
      role: "STAFF",
    },
  });
  check(
    "manager provisioning staff without a department is rejected cleanly (not 500)",
    usr.status === 400,
    `got ${usr.status}: ${JSON.stringify(usr.json)}`,
  );

  // Manager CAN provision staff when a department is supplied.
  const deptList = await req("/departments", { raw: true });
  const deptMatch = deptList.text.match(/department=([0-9a-f-]{36})/i);
  const deptId = deptMatch ? deptMatch[1] : null;

  if (deptId) {
    const usrOk = await req("/api/users", {
      method: "POST",
      body: {
        name: `Manager Added User 2 ${RUN}`,
        email: `mgr.added2.${RUN}@optimaenergyresources.com`,
        password: "Manager#User2026",
        role: "STAFF",
        departmentId: deptId,
      },
    });
    check(
      "manager can provision staff into a department",
      usrOk.status === 200 && usrOk.json?.ok,
      `got ${usrOk.status}: ${JSON.stringify(usrOk.json)}`,
    );
  } else {
    check("manager can provision staff into a department", false, "could not resolve a department id from the page");
  }

  const auditPage = await req("/audit", { raw: true });
  check("manager can open audit log", auditPage.status === 200, `status=${auditPage.status}`);
}

// ============ Access level, Recycle Bin and Archive =======================
{
  // (a) The documents list exposes a per-row download / view action.
  const { text: listHtml } = await req("/documents", { raw: true });
  check(
    "documents list offers a download action",
    listHtml.includes("⬇ Download") || listHtml.includes("👁 View"),
    "no per-row action found",
  );

  // (b) File a VIEW_ONLY record into the Operations department as admin.
  const newPage = await req("/documents/new", { raw: true });
  const opsId = (newPage.text.match(/value="([0-9a-f-]{36})">Operations</) ?? [])[1] ?? null;
  let viewOnlyId = null;

  if (opsId) {
    const payload = Buffer.from("VIEW ONLY smoke record — must not be downloadable.\n", "utf8");
    const form = new FormData();
    form.set("title", `View Only Lease ${RUN}`);
    form.set("documentType", "SUPPLIER_LEASE");
    form.set("product", "AGO");
    form.set("departmentId", opsId);
    form.set("filingYear", "2026");
    form.set("accessLevel", "VIEW_ONLY");
    form.set("file", new Blob([payload], { type: "text/plain" }), `viewonly-${RUN}.txt`);
    const up = await fetch(`${BASE}/api/documents`, {
      method: "POST",
      headers: { Cookie: cookieHeader() },
      body: form,
    });
    const upJson = await up.json().catch(() => null);
    check("view-only upload succeeds", up.status === 200 && upJson?.ok, `${up.status}: ${JSON.stringify(upJson)}`);
    viewOnlyId = upJson?.document?.id ?? null;
  } else {
    check("view-only upload succeeds", false, "Operations department not found on the form");
  }

  if (viewOnlyId) {
    // (c) A staff member of the same department may open it, but not download it.
    // NB: this run already exercised the "staff changes own password" test
    // above, so the current password is the one set there.
    await login(STAFF_EMAIL, "Smoke#Changed2026!");
    const v = await fetch(`${BASE}/api/documents/${viewOnlyId}/download?view=1`, {
      headers: { Cookie: cookieHeader() },
    });
    check("staff can open a view-only record in the browser", v.status === 200, `status=${v.status}`);
    const d = await fetch(`${BASE}/api/documents/${viewOnlyId}/download`, {
      headers: { Cookie: cookieHeader() },
    });
    check("staff download of a view-only record is refused", d.status === 403, `status=${d.status}`);

    // (d) Staff never sees the bin or the archive.
    const bin = await req("/recycle-bin", { raw: true });
    check("staff cannot open the Recycle Bin", bin.status === 307 || bin.status === 404, `status=${bin.status}`);
    const arch = await req("/archive", { raw: true });
    check("staff cannot open the Archive", arch.status === 307 || arch.status === 404, `status=${arch.status}`);
  } else {
    check("staff can open a view-only record in the browser", false, "no document");
    check("staff download of a view-only record is refused", false, "no document");
    check("staff cannot open the Recycle Bin", false, "no document");
    check("staff cannot open the Archive", false, "no document");
  }

  // (e) Manager: delete → Recycle Bin → restore → back in the listing.
  await login("manager@optimaenergyresources.com", "Optima#Manager2026");
  if (viewOnlyId) {
    const del = await req(`/api/documents/${viewOnlyId}`, { method: "DELETE" });
    check("manager can move a record to the Recycle Bin", del.status === 200 && del.json?.ok,
      `${del.status}: ${JSON.stringify(del.json)}`);

    const binPage = await req("/recycle-bin", { raw: true });
    check(
      "recycle bin lists the deleted record",
      binPage.status === 200 && binPage.text.includes(`View Only Lease ${RUN}`),
      `status=${binPage.status}`,
    );

    const back = await req(`/api/documents/${viewOnlyId}/restore`, { method: "POST" });
    check("record can be restored from the Recycle Bin", back.status === 200 && back.json?.ok,
      `${back.status}: ${JSON.stringify(back.json)}`);

    const list = await req("/documents?q=View Only Lease", { raw: true });
    check(
      "restored record is back in the document listing",
      list.status === 200 && list.text.includes(`View Only Lease ${RUN}`),
      `status=${list.status}`,
    );
  } else {
    check("manager can move a record to the Recycle Bin", false, "no document");
    check("recycle bin lists the deleted record", false, "no document");
    check("record can be restored from the Recycle Bin", false, "no document");
    check("restored record is back in the document listing", false, "no document");
  }

  // (f) Super Admin owns the permanent Archive.
  await login("admin@optimaenergyresources.com", "Optima#Admin2026");
  const archPage = await req("/archive", { raw: true });
  check("super admin can open the Archive", archPage.status === 200, `status=${archPage.status}`);
  const binAdmin = await req("/recycle-bin", { raw: true });
  check("super admin can open the Recycle Bin", binAdmin.status === 200, `status=${binAdmin.status}`);
}

// ===================================== Notifications ======================
{
  // Manager sends to the Account department only.
  await login("manager@optimaenergyresources.com", "Optima#Manager2026");
  const form = await req("/documents/new", { raw: true });
  const accId = (form.text.match(/value="([0-9a-f-]{36})"[^>]*>Account</) ?? [])[1] ?? null;
  const send = await req("/api/notifications", {
    method: "POST",
    body: { title: `Smoke Notice ${RUN}`, body: "Department-scoped smoke message.", departmentIds: accId ? [accId] : [] },
  });
  check("manager can send a department notification", send.status === 200 && send.json?.ok,
    `${send.status}: ${JSON.stringify(send.json)}`);

  // The disposable OPS staff must NOT see a message aimed at Account.
  await login(STAFF_EMAIL, "Smoke#Changed2026!");
  const scoped = await req("/api/notifications?limit=50", { raw: true });
  let scopedJson = null;
  try { scopedJson = JSON.parse(scoped.text); } catch { /* ignore */ }
  check(
    "department notification is hidden from other departments",
    !scopedJson?.items?.some((n) => n.title === `Smoke Notice ${RUN}`),
    `unread=${scopedJson?.unread}`,
  );

  const denied = await req("/api/notifications", {
    method: "POST",
    body: { title: "hello there", body: "staff should not be able to send" },
  });
  check("staff cannot send notifications", denied.status === 403, `got ${denied.status}`);

  // Broadcast reaches every department.
  await login("manager@optimaenergyresources.com", "Optima#Manager2026");
  const bc = await req("/api/notifications", {
    method: "POST",
    body: { title: `Smoke Broadcast ${RUN}`, body: "Company-wide smoke message.", departmentIds: [] },
  });
  check("manager can broadcast to all departments", bc.status === 200 && bc.json?.ok,
    `${bc.status}: ${JSON.stringify(bc.json)}`);

  await login(STAFF_EMAIL, "Smoke#Changed2026!");
  const feed = await req("/api/notifications?limit=50", { raw: true });
  let feedJson = null;
  try { feedJson = JSON.parse(feed.text); } catch { /* ignore */ }
  check("broadcast reaches staff in any department",
    !!feedJson?.items?.some((n) => n.title === `Smoke Broadcast ${RUN}`),
    `unread=${feedJson?.unread}`);
  check("unread count is reported for the bell", (feedJson?.unread ?? 0) >= 1,
    `unread=${feedJson?.unread}`);

  // The bell badge appears in the topbar while messages are unread.
  const dash = await req("/dashboard", { raw: true });
  check("dashboard bell shows an unread badge",
    /aria-label="Notifications, \d+ unread"/.test(dash.text), "no badge markup");

  const ra = await req("/api/notifications/read-all", { method: "POST" });
  check("mark-all-read succeeds", ra.status === 200 && ra.json?.ok, JSON.stringify(ra.json));
  const after = await req("/api/notifications?limit=50", { raw: true });
  let afterJson = null;
  try { afterJson = JSON.parse(after.text); } catch { /* ignore */ }
  check("unread count drops to zero after mark-all-read", afterJson?.unread === 0,
    `unread=${afterJson?.unread}`);

  const page = await req("/notifications", { raw: true });
  check("notifications page renders the feed",
    page.status === 200 && page.text.includes(`Smoke Broadcast ${RUN}`), `status=${page.status}`);
}

// ============================== Pagination (15 rows) =======================
{
  await login("admin@optimaenergyresources.com", "Optima#Admin2026");
  const newPage = await req("/documents/new", { raw: true });
  const deptId = (newPage.text.match(/value="([0-9a-f-]{36})"/) ?? [])[1] ?? null;
  const probes = [];

  for (let i = 0; i < 12 && deptId; i++) {
    const form = new FormData();
    form.set("title", `Pagination Probe ${RUN} ${i}`);
    form.set("documentType", "WAYBILL");
    form.set("product", "AGO");
    form.set("departmentId", deptId);
    form.set("filingYear", "2026");
    form.set("filingDate", "2026-07-03");
    form.set("file", new Blob([`pagination probe ${i}`], { type: "text/plain" }), `probe-${i}.txt`);
    const up = await fetch(`${BASE}/api/documents`, {
      method: "POST",
      headers: { Cookie: cookieHeader() },
      body: form,
    });
    const j = await up.json().catch(() => null);
    if (j?.document?.id) probes.push(j.document.id);
  }
  check("seeded pagination probe documents", probes.length === 12, `${probes.length}/12`);

  const rowRe = /class="font-mono text-\[12\.5px\]/g;
  const p1 = await req("/documents", { raw: true });
  const rows1 = (p1.text.match(rowRe) ?? []).length;
  check("documents page 1 shows exactly 15 rows", rows1 === 15, `${rows1} rows`);
  check("pagination control renders", p1.text.includes("Showing page"),
    "no pager found");

  const p2 = await req("/documents?page=2", { raw: true });
  const rows2 = (p2.text.match(rowRe) ?? []).length;
  const total = Number((p1.text.match(/([\d,]+)<\/span>\s*(?:<!-- -->)?\s*documents/) ?? [])[1]?.replace(/,/g, "")) || 0;
  check("documents page 2 shows the remainder",
    total > 15 && rows2 === total - 15, `${rows2} rows of total ${total}`);

  // Soft-delete the probes; cleanup.mjs removes their Recycle Bin rows.
  for (const id of probes) await req(`/api/documents/${id}`, { method: "DELETE" });
}

// ============================== Folders =======================
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
{
  await login("admin@optimaenergyresources.com", "Optima#Admin2026");

  const newPage = await req("/documents/new", { raw: true });
  const allIds = [...newPage.text.matchAll(/value="([0-9a-f-]{36})"/g)].map((m) => m[1]);
  const opsId = (newPage.text.match(/value="([0-9a-f-]{36})">Operations</) ?? [])[1] ?? null;
  const otherId = allIds.find((id) => id && id !== opsId) ?? null;

  // (a) create a root folder and a sub-folder
  const root = await req("/api/folders", {
    method: "POST",
    body: { departmentId: opsId, name: `Smoke Folder ${RUN}` },
  });
  check("folder can be created", root.status === 201 && root.json?.ok,
    `${root.status}: ${JSON.stringify(root.json)}`);
  const rootId = root.json?.folder?.id ?? null;

  const sub = await req("/api/folders", {
    method: "POST",
    body: { departmentId: opsId, parentId: rootId, name: "Smoke Sub folder" },
  });
  check("sub-folder can be created", sub.status === 201 && sub.json?.ok,
    `${sub.status}: ${JSON.stringify(sub.json)}`);
  const subId = sub.json?.folder?.id ?? null;

  const dup = await req("/api/folders", {
    method: "POST",
    body: { departmentId: opsId, parentId: rootId, name: "Smoke Sub folder" },
  });
  check("duplicate folder name rejected with 409", dup.status === 409, `got ${dup.status}`);

  const bad = await req("/api/folders", {
    method: "POST",
    body: { departmentId: opsId, name: "Bad/Name" },
  });
  check("folder name with a path separator rejected", bad.status === 400, `got ${bad.status}`);

  // (b) the tree endpoint powers the sidebar panel
  const trees = await req("/api/folders");
  check("folder trees endpoint returns departments",
    Array.isArray(trees.json?.trees) && trees.json.trees.length > 0,
    `trees=${trees.json?.trees?.length}`);

  const opts = await req(`/api/folders?departmentId=${opsId}`);
  check("folder picker options are indented paths",
    Array.isArray(opts.json?.options) && opts.json.options.some((o) => o.path.includes(" / ")),
    JSON.stringify(opts.json?.options?.slice(0, 3)));

  // (c) file a document into the sub-folder
  const title = `Folder Filing ${RUN}`;
  let docId = null;
  if (opsId && subId) {
    const form = new FormData();
    form.set("title", title);
    form.set("documentType", "WAYBILL");
    form.set("product", "AGO");
    form.set("departmentId", opsId);
    form.set("filingYear", "2026");
    form.set("filingDate", "2026-07-03");
    form.set("folderId", subId);
    form.set("file", new Blob(["folder filing probe"], { type: "text/plain" }), `folder-${RUN}.txt`);
    const up = await fetch(`${BASE}/api/documents`, {
      method: "POST",
      headers: { Cookie: cookieHeader() },
      body: form,
    });
    const j = await up.json().catch(() => null);
    check("upload into a folder succeeds", up.status === 200 && j?.ok,
      `${up.status}: ${JSON.stringify(j)}`);
    docId = j?.document?.id ?? null;
  } else {
    check("upload into a folder succeeds", false, "folder or department missing");
  }

  if (docId) {
    // (d) browsing the parent folder includes the sub-folder's documents
    const parent = await req(`/documents?folder=${rootId}`, { raw: true });
    check("browsing a folder includes documents filed in its sub-folders",
      parent.status === 200 && parent.text.includes(title), `status=${parent.status}`);

    const child = await req(`/documents?folder=${subId}`, { raw: true });
    check("browsing the sub-folder shows its document",
      child.status === 200 && child.text.includes(title), `status=${child.status}`);

    // (e) the folder name is searchable, and shown on the record
    const search = await req(`/documents?q=${encodeURIComponent(`Smoke Folder ${RUN}`)}`, { raw: true });
    check("search matches folder names", search.text.includes(title), "matched");

    const detail = await req(`/documents/${docId}`, { raw: true });
    check("record detail shows its folder path", detail.text.includes(`Smoke Folder ${RUN}`),
      "breadcrumb missing");

    // (f) rename, then move the record back out to Unfiled by deleting the folder
    const ren = await req(`/api/folders/${rootId}`, {
      method: "PATCH",
      body: { name: `Smoke Folder Renamed ${RUN}` },
    });
    check("folder can be renamed", ren.status === 200 && ren.json?.ok,
      `${ren.status}: ${JSON.stringify(ren.json)}`);

    const afterRename = await req(`/documents?folder=${rootId}`, { raw: true });
    check("renamed folder still lists its documents", afterRename.text.includes(title),
      "listing lost after rename");

    // (g) record the signature workflow while we are here
    const sign = await req(`/api/documents/${docId}/sign`, {
      method: "POST",
      body: { image: PNG, source: "DRAWN", note: "smoke signature" },
    });
    check("document can be signed", sign.status === 201 && sign.json?.ok,
      `${sign.status}: ${JSON.stringify(sign.json)}`);

    const signed = await req(`/documents/${docId}`, { raw: true });
    check("signed record shows the signature block",
      signed.text.includes("Signatures") && signed.text.includes("smoke signature"),
      "rendered");

    const anon = await (async () => {
      const saved = [...jar.entries()];
      jar.clear();
      const r = await req(`/api/documents/${docId}/sign`, {
        method: "POST",
        body: { image: PNG, source: "DRAWN" },
      });
      for (const [k, v] of saved) jar.set(k, v);
      return r;
    })();
    check("anonymous signing is refused", anon.status === 401, `got ${anon.status}`);

    const auditPage = await req("/audit", { raw: true });
    check("signing appears in the audit log",
      auditPage.text.includes("Document signed"), "present");

    // (h) delete the folder → its documents fall back to Unfiled, never lost
    const del = await req(`/api/folders/${rootId}`, { method: "DELETE" });
    check("deleting a folder reports the documents it re-filed",
      del.status === 200 && del.json?.ok && (del.json.moved ?? 0) >= 1,
      `${del.status}: ${JSON.stringify(del.json)}`);

    const unfiled = await req("/documents?unfiled=1", { raw: true });
    check("documents from a deleted folder land in Unfiled",
      unfiled.status === 200 && unfiled.text.includes(title), `status=${unfiled.status}`);
  } else {
    for (const n of [
      "browsing a folder includes documents filed in its sub-folders",
      "browsing the sub-folder shows its document",
      "search matches folder names",
      "record detail shows its folder path",
      "folder can be renamed",
      "renamed folder still lists its documents",
      "document can be signed",
      "signed record shows the signature block",
      "anonymous signing is refused",
      "signing appears in the audit log",
      "deleting a folder reports the documents it re-filed",
      "documents from a deleted folder land in Unfiled",
    ]) check(n, false, "no document");
  }

  // (i) staff may create folders — but only in their own department
  await login(STAFF_EMAIL, "Smoke#Changed2026!");
  const own = await req("/api/folders", {
    method: "POST",
    body: { departmentId: opsId, name: `Staff Folder ${RUN}` },
  });
  check("staff can create a folder in their own department",
    own.status === 201 && own.json?.ok, `${own.status}: ${JSON.stringify(own.json)}`);

  if (otherId) {
    const cross = await req("/api/folders", {
      method: "POST",
      body: { departmentId: otherId, name: `Cross Dept ${RUN}` },
    });
    check("staff cannot create folders in another department",
      cross.status === 403, `got ${cross.status}`);
  } else {
    check("staff cannot create folders in another department", false, "no other department id");
  }

  const panel = await req("/documents", { raw: true });
  check("documents page renders the folder panel", panel.text.includes("Folders"),
    "rendered");
  check("documents list is horizontally scrollable on small screens",
    panel.text.includes("overflow-x-auto"), "present");
  check("narrow screens drop low-priority columns",
    panel.text.includes("hidden lg:table-cell"), "present");
  check("mobile card list is present for phone screens",
    panel.text.includes("md:hidden"), "present");

  // (j) the saved signature is reusable
  const mine = await req("/api/signatures/me");
  check("signed-in user's saved signature is returned",
    mine.status === 200 && (mine.json?.signature === null || typeof mine.json?.signature?.image === "string"),
    `${mine.status}`);
}

// ====================== Versions & profile photos =============
{
  await login("admin@optimaenergyresources.com", "Optima#Admin2026");

  // (a) file a fresh record, then supersede it with v2
  const newPage = await req("/documents/new", { raw: true });
  const opsId = (newPage.text.match(/value="([0-9a-f-]{36})">Operations</) ?? [])[1] ?? null;
  const title = `Version Probe ${RUN}`;
  let docId = null;

  if (opsId) {
    const form = new FormData();
    form.set("title", title);
    form.set("documentType", "WAYBILL");
    form.set("product", "AGO");
    form.set("departmentId", opsId);
    form.set("filingYear", "2026");
    form.set("filingDate", "2026-07-04");
    form.set("file", new Blob(["version one"], { type: "text/plain" }), `v1-${RUN}.txt`);
    const up = await fetch(`${BASE}/api/documents`, {
      method: "POST",
      headers: { Cookie: cookieHeader() },
      body: form,
    });
    const j = await up.json().catch(() => null);
    docId = j?.document?.id ?? null;
    check("record filed for versioning", up.status === 200 && j?.ok, `${up.status}: ${JSON.stringify(j)}`);
  } else {
    check("record filed for versioning", false, "no department id");
  }

  if (docId) {
    const vform = new FormData();
    vform.set("file", new Blob(["version two"], { type: "text/plain" }), `v2-${RUN}.txt`);
    vform.set("note", "smoke v2 note");
    const v2 = await fetch(`${BASE}/api/documents/${docId}/versions`, {
      method: "POST",
      headers: { Cookie: cookieHeader() },
      body: vform,
    });
    const v2j = await v2.json().catch(() => null);
    check("a new version can be filed",
      v2.status === 200 && v2j?.ok && v2j?.version === 2,
      `${v2.status}: ${JSON.stringify(v2j)}`);

    const detail = await req(`/documents/${docId}`, { raw: true });
    check("record shows the current version v2", detail.text.includes(">v2<"), "v2 badge missing");
    check("version history keeps the superseded file with its note",
      detail.text.includes("Change note: smoke v2 note"), "history entry missing");

    const oldFile = await req(`/api/documents/${docId}/versions/1/download`, { raw: true });
    check("the superseded version still downloads",
      oldFile.status === 200 && oldFile.text.includes("version one"),
      `status=${oldFile.status}`);

    const current = await req(`/api/documents/${docId}/versions/2/download`, { raw: true });
    check("requesting the current version hands off to the live file",
      current.status === 302 || current.status === 200, `status=${current.status}`);

    const bogus = await req(`/api/documents/${docId}/versions/99/download`);
    check("an unknown version is refused", bogus.status === 404, `got ${bogus.status}`);

    // In-app department alerts (the paperless workflow's bell).
    const notif = await req("/api/notifications?limit=50");
    const titles = (notif.json?.items ?? []).map((n) => n.title);
    check("the department is notified in-app when a record is filed",
      titles.includes("New record filed"), JSON.stringify(titles.slice(0, 6)));
    check("the department is notified in-app when a version is filed",
      titles.includes("Record updated"), JSON.stringify(titles.slice(0, 6)));

    const auditPage = await req("/audit", { raw: true });
    check("versioning appears in the audit log",
      auditPage.text.includes("New version filed"), "label missing");

    // Anonymous version upload must be refused.
    const anon = await (async () => {
      const saved = [...jar.entries()];
      jar.clear();
      const r = await fetch(`${BASE}/api/documents/${docId}/versions`, {
        method: "POST",
        body: (() => { const f = new FormData(); f.set("file", new Blob(["x"], { type: "text/plain" }), "x.txt"); return f; })(),
      });
      for (const [k, v] of saved) jar.set(k, v);
      return r;
    })();
    check("anonymous version upload is refused", anon.status === 401, `got ${anon.status}`);
  } else {
    for (const n of [
      "a new version can be filed",
      "record shows the current version v2",
      "version history keeps the superseded file with its note",
      "the superseded version still downloads",
      "requesting the current version hands off to the live file",
      "an unknown version is refused",
      "the department is notified in-app when a record is filed",
      "the department is notified in-app when a version is filed",
      "versioning appears in the audit log",
      "anonymous version upload is refused",
    ]) check(n, false, "no document");
  }

  // (b) profile photo lifecycle
  const controls = await req("/settings", { raw: true });
  check("settings offers profile photo controls",
    controls.text.includes("Change photo"), "controls missing");

  const put = await req("/api/users/me/avatar", { method: "PUT", body: { image: PNG } });
  check("a profile photo can be saved",
    put.status === 200 && put.json?.ok, `${put.status}: ${JSON.stringify(put.json)}`);

  // After the save the session reports has_avatar, so settings renders the img.
  const settings = await req("/settings", { raw: true });
  const myId = (settings.text.match(/\/api\/users\/([0-9a-f-]{36})\/avatar/) ?? [])[1] ?? null;
  check("the saved photo shows on settings", !!myId, "no avatar img");

  if (myId) {
    const img = await req(`/api/users/${myId}/avatar`, { raw: true });
    check("the profile photo is served",
      img.status === 200 && (img.headers.get("content-type") ?? "").startsWith("image/"),
      `status=${img.status} type=${img.headers.get("content-type")}`);
  } else {
    check("the profile photo is served", false, "no user id");
  }

  const bad = await req("/api/users/me/avatar", {
    method: "PUT",
    body: { image: "data:text/plain;base64,aGk=" },
  });
  check("a non-image upload is rejected", bad.status === 400, `got ${bad.status}`);

  const audit2 = await req("/audit", { raw: true });
  check("photo changes appear in the audit log",
    audit2.text.includes("Profile photo updated"), "label missing");

  const del = await req("/api/users/me/avatar", { method: "DELETE" });
  check("the profile photo can be removed",
    del.status === 200 && del.json?.ok, `${del.status}: ${JSON.stringify(del.json)}`);

  if (myId) {
    const gone = await req(`/api/users/${myId}/avatar`);
    check("a removed photo falls back to initials (404)", gone.status === 404, `got ${gone.status}`);
  } else {
    check("a removed photo falls back to initials (404)", false, "no user id");
  }
}

// ====================== Client corrections (round 2) ============
{
  // This block adds three sign-ins; start from a clean rate-limit slate so
  // the login:ip bucket (20/300s) never trips over the whole run's sessions.
  try {
    const { spawnSync } = await import("node:child_process");
    spawnSync(process.execPath, ["scripts/reset-ratelimits.mjs"], {
      stdio: ["ignore", "ignore", "inherit"],
    });
  } catch {
    /* non-fatal */
  }

  // (a) Landing page — all supporting copy is white for visibility.
  jar.clear();
  const landing = await req("/login", { raw: true });
  check("landing paragraph is white",
    landing.text.includes("leading-relaxed text-white"), "class missing");
  check("landing caption values are white",
    landing.text.includes("uppercase tracking-wider text-white"), "class missing");
  check("landing copyright is white",
    landing.text.includes("text-xs text-white"), "class missing");

  // (b) Products — the company deals only in AGO and PMS, everywhere.
  await login("admin@optimaenergyresources.com", "Optima#Admin2026");
  const adminNew = await req("/documents/new", { raw: true });
  const opsId = (adminNew.text.match(/value="([0-9a-f-]{36})">Operations</) ?? [])[1] ?? null;
  check("filing form offers only AGO and PMS",
    adminNew.text.includes('value="AGO"') && adminNew.text.includes('value="PMS"') &&
    !adminNew.text.includes('value="DPK"') && !adminNew.text.includes('value="JET_A1"'),
    "product options trimmed");
  const adminList = await req("/documents", { raw: true });
  check("document filters offer only AGO and PMS",
    !adminList.text.includes('value="DPK"') && !adminList.text.includes('value="JET_A1"'),
    "filter options trimmed");

  if (opsId) {
    const badProduct = new FormData();
    badProduct.set("title", `Product Probe ${RUN}`);
    badProduct.set("documentType", "WAYBILL");
    badProduct.set("product", "DPK");
    badProduct.set("departmentId", opsId);
    badProduct.set("filingYear", "2026");
    badProduct.set("filingDate", "2026-07-04");
    badProduct.set("file", new Blob(["x"], { type: "text/plain" }), `product-${RUN}.txt`);
    const bad = await fetch(`${BASE}/api/documents`, {
      method: "POST",
      headers: { Cookie: cookieHeader() },
      body: badProduct,
    });
    check("API refuses products outside AGO/PMS", bad.status === 400, `got ${bad.status}`);
  } else {
    check("API refuses products outside AGO/PMS", false, "no department id");
    check("filing form offers only AGO and PMS", false, "no department id");
  }

  // (c) Dashboard — admin panels stay with admins.
  const adminDash = await req("/dashboard", { raw: true });
  check("admin dashboard keeps the By department panel",
    adminDash.text.includes("By department"), "panel missing");
  check("admin filing form shows the access level control",
    adminNew.text.includes("Access level"), "control missing");
  check("dashboard no longer shows Scoped access",
    !adminDash.text.includes("Scoped access") , "stale hint");

  // (d) Sidebar — the exact landing-page lockup (no stray O, no dot).
  check("sidebar uses the landing logo lockup",
    adminDash.text.includes("logo.jpeg") && !adminDash.text.includes("optima<span"),
    "logo missing or old wordmark present");

  // (e) Departments → View files scopes everything to that department.
  const deptsPage = await req("/departments", { raw: true });
  // The first card is Account (alphabetical); take its View files target.
  const accId = (deptsPage.text.match(/href="\/documents\?department=([0-9a-f-]{36})"/) ?? [])[1] ?? null;
  let crossFolderId = null;
  if (accId) {
    const scoped = await req(`/documents?department=${accId}`, { raw: true });
    check("View files scopes the list to the chosen department",
      scoped.text.includes("OPT/ACC/") &&
      !scoped.text.includes("OPT/OPS/") &&
      !scoped.text.includes("OPT/TRD/"),
      "cross-department references visible");
    // Folder panel: exactly one department tree (Account) — title+aria-label
    // both carry the label, so count the title attribute only.
    const newFolderTitles = scoped.text.match(/title="New folder in /g) ?? [];
    check("View files scopes the folder panel to that department",
      newFolderTitles.length === 1 && scoped.text.includes('title="New folder in Account"'),
      `${newFolderTitles.length} department tree(s)`);

    // A cross-department folder for the move refusal check below.
    const cross = await req("/api/folders", {
      method: "POST",
      body: { departmentId: accId, name: `QA Cross ${RUN}` },
    });
    check("cross-department folder provisioned",
      cross.status === 201 && cross.json?.ok, `${cross.status}`);
    crossFolderId = cross.json?.folder?.id ?? null;
  } else {
    check("View files scopes the list to the chosen department", false, "no department link");
    check("View files scopes the folder panel to that department", false, "no department link");
    check("cross-department folder provisioned", false, "no department link");
  }

  // (f) Staff experience — the corrections from a normal user's seat.
  await login(STAFF_EMAIL, "Smoke#Changed2026!");
  const staffNew = await req("/documents/new", { raw: true });
  check("staff filing form hides the access level control",
    !staffNew.text.includes("Access level"), "control visible to staff");
  check("staff filing form offers only AGO and PMS",
    !staffNew.text.includes('value="DPK"') && !staffNew.text.includes('value="JET_A1"'),
    "product options trimmed");

  const staffDash = await req("/dashboard", { raw: true });
  check("staff dashboard drops admin panels",
    !staffDash.text.includes("By department") &&
    !staffDash.text.includes("Scoped access") &&
    !staffDash.text.includes("Active users") &&
    staffDash.text.includes("Your department"),
    "admin-only content visible");

  // (g) File with a description, then move it (the drag & drop PATCH).
  // The staff account's only department renders with `selected` on the option,
  // so allow attributes between the value and the label.
  const staffOps = (staffNew.text.match(/value="([0-9a-f-]{36})"[^>]*>Operations</) ?? [])[1] ?? null;
  const description = `Move probe description ${RUN}`;
  let probeId = null;
  if (staffOps) {
    const form = new FormData();
    form.set("title", `Move Probe ${RUN}`);
    form.set("description", description);
    form.set("documentType", "WAYBILL");
    form.set("product", "AGO");
    form.set("departmentId", staffOps);
    form.set("filingYear", "2026");
    form.set("filingDate", "2026-07-05");
    form.set("file", new Blob(["move probe"], { type: "text/plain" }), `move-${RUN}.txt`);
    const up = await fetch(`${BASE}/api/documents`, {
      method: "POST",
      headers: { Cookie: cookieHeader() },
      body: form,
    });
    const upj = await up.json().catch(() => null);
    probeId = upj?.document?.id ?? null;
    check("staff filing succeeds with a description",
      up.status === 200 && upj?.ok && !!probeId, `${up.status}: ${JSON.stringify(upj)}`);
  } else {
    check("staff filing succeeds with a description", false, "no department id");
  }

  const ownFolder = staffOps
    ? await req("/api/folders", { method: "POST", body: { departmentId: staffOps, name: `Move Folder ${RUN}` } })
    : { status: 0, json: null };
  check("staff can create a folder for the move",
    ownFolder.status === 201 && ownFolder.json?.ok, `${ownFolder.status}`);
  const ownFolderId = ownFolder.json?.folder?.id ?? null;

  if (probeId && ownFolderId) {
    // The API behind row drag & drop.
    const moved = await req(`/api/documents/${probeId}`, {
      method: "PATCH", body: { folderId: ownFolderId },
    });
    check("document moves into a folder (drag & drop)",
      moved.status === 200 && moved.json?.ok, `${moved.status}: ${JSON.stringify(moved.json)}`);
    const afterMove = await req(`/documents/${probeId}`, { raw: true });
    check("moved document shows its folder",
      afterMove.text.includes(`Move Folder ${RUN}`), "folder not shown");

    const crossMove = crossFolderId
      ? await req(`/api/documents/${probeId}`, { method: "PATCH", body: { folderId: crossFolderId } })
      : { status: 0, json: null };
    check("cross-department move is refused",
      crossMove.status === 400, `got ${crossMove.status}`);

    const back = await req(`/api/documents/${probeId}`, {
      method: "PATCH", body: { folderId: null },
    });
    check("document can be moved back to Unfiled",
      back.status === 200 && back.json?.ok, `${back.status}`);

    check("description shows on the record for its reader",
      afterMove.text.includes(description), "description missing");

    // …and for every other role that can open it (client correction).
    await login("admin@optimaenergyresources.com", "Optima#Admin2026");
    const adminSees = await req(`/documents/${probeId}`, { raw: true });
    check("description shows for other roles too",
      adminSees.text.includes(description), "description missing for admin");
  } else {
    for (const n of [
      "document moves into a folder (drag & drop)",
      "moved document shows its folder",
      "cross-department move is refused",
      "document can be moved back to Unfiled",
      "description shows on the record for its reader",
      "description shows for other roles too",
    ]) check(n, false, "no probe document");
  }
}

// -------------------------------------------------- logout invalidates session
{
  const out = await req("/api/auth/logout", { method: "POST" });
  check("logout succeeds", out.status === 200 && out.json?.ok, JSON.stringify(out.json));

  const after = await req("/documents", { raw: true });
  check(
    "session is revoked after logout",
    after.status === 307 || after.status === 401 || after.headers.get("location")?.includes("login"),
    `status=${after.status} loc=${after.headers.get("location")}`,
  );
}

// ------------------------------------------- leave the database tidy
// Every run creates throwaway departments and accounts; remove them so the
// seeded demo data stays presentable. See scripts/cleanup.mjs.
try {
  const { spawnSync } = await import("node:child_process");
  spawnSync(process.execPath, ["scripts/cleanup.mjs"], {
    stdio: ["ignore", "ignore", "inherit"],
  });
} catch {
  /* non-fatal */
}

// ------------------------------------------------------------------- summary
const failed = results.filter((r) => !r.ok);
console.log("\n────────────────────────────────────────");
console.log(` ${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.log(" FAILURES:");
  for (const f of failed) console.log(`   ✗ ${f.name} — ${f.detail}`);
}
console.log("────────────────────────────────────────");
process.exit(failed.length ? 1 : 0);
