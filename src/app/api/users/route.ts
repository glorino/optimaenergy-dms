import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession, hashPassword } from "@/lib/auth";
import { requireUser, requireCapability, assertDepartmentAccess, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { notifications } from "@/lib/mail";
import { clientIp, clientAgent, rateLimit, tooMany } from "@/lib/security";
import { validatePassword } from "@/lib/auth";
import { ROLE_LABELS, type Role } from "@/lib/brand";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  name: z.string().trim().min(2, "Enter the full name.").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
  password: z.string().min(1, "A password is required."),
  role: z.enum(["SUPER_ADMIN", "MANAGER", "DEPARTMENT_ADMIN", "STAFF"]),
  departmentId: z.string().uuid().optional().nullable(),
  jobTitle: z.string().trim().max(120).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
});

export async function POST(req: Request) {
  try {
    const actor = requireUser(await getSession());
    requireCapability(actor, "user:create");

    const ip = clientIp(req.headers);
    const limited = await rateLimit({
      bucket: `user-create:${actor.id}`,
      limit: 30,
      windowSeconds: 300,
    });
    if (!limited.allowed) return tooMany(limited.resetAt);

    const body = await req.json().catch(() => null);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input." },
        { status: 400 },
      );
    }
    const data = parsed.data;

    // --- Role escalation guard -------------------------------------------
    // A department admin may only create STAFF in their own department.
    if (actor.role === "DEPARTMENT_ADMIN" && data.role !== "STAFF") {
      return NextResponse.json(
        { error: "You can only create Staff accounts in your department." },
        { status: 403 },
      );
    }
    if (actor.role !== "SUPER_ADMIN" && data.role === "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "Only a Super Admin can create Super Admin accounts." },
        { status: 403 },
      );
    }

    // --- Department scoping ----------------------------------------------
    let departmentId = data.departmentId ?? null;
    const isGlobal = actor.role === "SUPER_ADMIN" || actor.role === "MANAGER";

    if (actor.role === "DEPARTMENT_ADMIN") departmentId = actor.departmentId;
    if (!isGlobal && data.departmentId && data.departmentId !== actor.departmentId) {
      return NextResponse.json(
        { error: "You cannot add users to another department." },
        { status: 403 },
      );
    }

    // STAFF and DEPARTMENT_ADMIN must belong to a department — regardless of
    // which role is creating them. Mirrors the users_department_required CHECK.
    const roleRequiresDepartment =
      data.role === "STAFF" || data.role === "DEPARTMENT_ADMIN";
    if (roleRequiresDepartment && !departmentId) {
      return NextResponse.json(
        { error: "Select a department — Staff and Department Admin accounts must belong to one." },
        { status: 400 },
      );
    }
    if (!isGlobal && !departmentId) {
      return NextResponse.json({ error: "A department is required." }, { status: 400 });
    }

    const pw = validatePassword(data.password);
    if (!pw.ok) return NextResponse.json({ error: pw.reason }, { status: 400 });

    // --- Uniqueness -------------------------------------------------------
    const existing = await sql`
      SELECT id FROM users WHERE lower(email) = ${data.email} LIMIT 1
    `;
    if (existing.length) {
      return NextResponse.json(
        { error: "An account with that email address already exists." },
        { status: 409 },
      );
    }

    if (departmentId) {
      const dept = await sql`
        SELECT id, name FROM departments WHERE id = ${departmentId} AND is_active
      `;
      if (!dept.length) {
        return NextResponse.json({ error: "Department not found." }, { status: 404 });
      }
    }

    const passwordHash = await hashPassword(data.password);

    // Unique username: the email local-part, numbered when already taken.
    // (Usernames never contain "@", so login can tell them apart from emails.)
    const base =
      data.email.split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "") || "user";
    let username = base;
    for (let n = 2; n <= 99; n++) {
      const clash = await sql`SELECT 1 FROM users WHERE lower(username) = ${username} LIMIT 1`;
      if (!clash.length) break;
      username = `${base}${n}`;
    }

    const rows = await sql`
      INSERT INTO users
        (email, username, name, password_hash, role, department_id, job_title, phone,
         is_active, must_change_password, created_by)
      VALUES
        (${data.email}, ${username}, ${data.name}, ${passwordHash}, ${data.role}, ${departmentId},
         ${data.jobTitle || null}, ${data.phone || null}, TRUE, TRUE, ${actor.id})
      RETURNING id, email, username, name, role, department_id, created_at
    `;
    const created = rows[0];

    const deptName =
      (departmentId
        ? (await sql`SELECT name FROM departments WHERE id = ${departmentId}`)[0]?.name
        : null) ?? "No department";

    await audit(
      actor,
      {
        action: "user.created",
        entityType: "user",
        entityId: created.id as string,
        summary: `Created account for ${data.name} (${ROLE_LABELS[data.role as Role]})`,
        metadata: { email: data.email, username, role: data.role, departmentId },
        departmentId,
      },
      { ip, userAgent: clientAgent(req.headers) },
    );

    // Credentials email (best-effort)
    await notifications.accountCreated(
      data.email,
      data.name,
      data.password,
      deptName,
      ROLE_LABELS[data.role as Role],
    );

    return NextResponse.json({
      ok: true,
      user: {
        id: created.id,
        name: created.name,
        email: created.email,
        role: created.role,
      },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[users:create]", err);
    return NextResponse.json({ error: "Unable to create the account." }, { status: 500 });
  }
}
