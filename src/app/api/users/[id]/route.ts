import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession, hashPassword, validatePassword, revokeAllSessions } from "@/lib/auth";
import { requireUser, requireCapability, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { notifications } from "@/lib/mail";
import { clientIp, clientAgent } from "@/lib/security";
import { randomBytes } from "crypto";
import { ROLE_LABELS, type Role } from "@/lib/brand";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(2).max(120).optional(),
  role: z.enum(["SUPER_ADMIN", "MANAGER", "DEPARTMENT_ADMIN", "STAFF"]).optional(),
  departmentId: z.string().uuid().nullable().optional(),
  jobTitle: z.string().trim().max(120).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  isActive: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  try {
    const actor = requireUser(await getSession());
    const body = await req.json().catch(() => null);
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input." },
        { status: 400 },
      );
    }
    const data = parsed.data;

    const rows = await sql`
      SELECT id, email, name, role, department_id, is_active, department_id
      FROM users WHERE id = ${data.id} LIMIT 1
    `;
    if (!rows.length) return NextResponse.json({ error: "User not found." }, { status: 404 });
    const target = rows[0] as { id: string; email: string; name: string; role: Role; department_id: string | null; is_active: boolean };

    // Access check: self, global roles, or same-department department admin.
    const isGlobal = actor.role === "SUPER_ADMIN" || actor.role === "MANAGER";
    const isSelf = actor.id === target.id;

    if (!isGlobal && !isSelf) {
      requireCapability(actor, "user:update:any");
      if (actor.role !== "DEPARTMENT_ADMIN" || target.department_id !== actor.departmentId) {
        return NextResponse.json({ error: "You cannot modify this account." }, { status: 403 });
      }
      if (target.role !== "STAFF" && data.role !== undefined && data.role !== target.role) {
        return NextResponse.json(
          { error: "Only a Manager or Super Admin can change account roles." },
          { status: 403 },
        );
      }
    }

    if (data.role === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "Only a Super Admin can assign that role." },
        { status: 403 },
      );
    }

    // Never let a user escalate their own role.
    if (isSelf && data.role && data.role !== target.role && actor.role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "You cannot change your own role." }, { status: 403 });
    }

    // Department admins cannot move users out of their department.
    if (!isGlobal && data.departmentId !== undefined && data.departmentId !== actor.departmentId) {
      return NextResponse.json(
        { error: "You cannot move users to another department." },
        { status: 403 },
      );
    }

    const sets: string[] = [];
    const params: unknown[] = [];
    const push = (col: string, val: unknown) => {
      params.push(val);
      sets.push(`${col} = $${params.length}`);
    };

    if (data.name !== undefined) push("name", data.name);
    if (data.role !== undefined) push("role", data.role);
    if (data.departmentId !== undefined) push("department_id", data.departmentId);
    if (data.jobTitle !== undefined) push("job_title", data.jobTitle || null);
    if (data.phone !== undefined) push("phone", data.phone || null);
    if (data.isActive !== undefined) push("is_active", data.isActive);

    // Keep the department requirement consistent with the CHECK constraint.
    const resultingRole = data.role ?? target.role;
    const resultingDept =
      data.departmentId !== undefined ? data.departmentId : target.department_id;
    if (
      (resultingRole === "STAFF" || resultingRole === "DEPARTMENT_ADMIN") &&
      !resultingDept
    ) {
      return NextResponse.json(
        { error: "Staff and Department Admin accounts must belong to a department." },
        { status: 400 },
      );
    }

    if (!sets.length) return NextResponse.json({ ok: true, unchanged: true });

    params.push(target.id);
    const { neon } = await import("@neondatabase/serverless");
    const run = neon(process.env.DATABASE_URL!);
    await run(`UPDATE users SET ${sets.join(", ")} WHERE id = $${params.length}`, params);

    // Deactivating revokes every live session immediately.
    if (data.isActive === false) {
      await revokeAllSessions(target.id);
    }

    await audit(
      actor,
      {
        action: data.isActive === false ? "user.deactivated" : data.isActive === true ? "user.reactivated" : "user.updated",
        entityType: "user",
        entityId: target.id,
        summary: `Updated account for ${target.name}`,
        metadata: { ...data },
        departmentId: target.department_id,
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[users:update]", err);
    return NextResponse.json({ error: "Unable to update the account." }, { status: 500 });
  }
}

/** Reset a user's password — generates a strong temporary one and emails it. */
const resetSchema = z.object({ id: z.string().uuid().optional() });

export async function PUT(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const actor = requireUser(await getSession());
    requireCapability(actor, "user:reset_password");

    const { id: pathId } = await ctx.params;
    const body = await req.json().catch(() => null);
    const parsed = resetSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid input." }, { status: 400 });
    }

    // The path parameter is authoritative; body id is only a fallback.
    const targetId = pathId ?? parsed.data.id;
    if (!targetId) {
      return NextResponse.json({ error: "Invalid input." }, { status: 400 });
    }

    const rows = await sql`
      SELECT id, email, name, role, department_id, is_active
      FROM users WHERE id = ${targetId} LIMIT 1
    `;
    if (!rows.length) return NextResponse.json({ error: "User not found." }, { status: 404 });
    const target = rows[0] as { id: string; email: string; name: string; role: Role; department_id: string | null; is_active: boolean };

    const isGlobal = actor.role === "SUPER_ADMIN" || actor.role === "MANAGER";
    if (!isGlobal) {
      if (actor.role !== "DEPARTMENT_ADMIN" || target.department_id !== actor.departmentId) {
        return NextResponse.json({ error: "You cannot reset this account." }, { status: 403 });
      }
      if (target.role !== "STAFF") {
        return NextResponse.json(
          { error: "Only a Manager or Super Admin can reset that account." },
          { status: 403 },
        );
      }
    }
    if (target.role === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "Only a Super Admin can reset a Super Admin account." },
        { status: 403 },
      );
    }

    const temp = generateTempPassword();
    const hash = await hashPassword(temp);

    await sql`
      UPDATE users
      SET password_hash = ${hash}, must_change_password = TRUE,
          failed_attempts = 0, locked_until = NULL, password_changed_at = now()
      WHERE id = ${target.id}
    `;
    await revokeAllSessions(target.id);

    await audit(
      actor,
      {
        action: "user.password_reset",
        entityType: "user",
        entityId: target.id,
        summary: `Reset password for ${target.name}`,
        departmentId: target.department_id,
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    await notifications.passwordReset(target.email, target.name, temp);

    return NextResponse.json({ ok: true, temporaryPassword: temp });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[users:reset]", err);
    return NextResponse.json({ error: "Unable to reset the password." }, { status: 500 });
  }
}

function generateTempPassword(): string {
  // Meets the policy: 10+ chars, upper, lower, digit, symbol.
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const symbols = "!@#$%&*?-_=+";
  const all = lower + upper + digits + symbols;
  const pick = (set: string) => set[randomBytes(1)[0] % set.length];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  for (let i = 0; i < 12; i++) chars.push(all[randomBytes(1)[0] % all.length]);
  // Shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomBytes(1)[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
