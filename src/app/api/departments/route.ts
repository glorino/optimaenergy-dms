import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { requireUser, requireCapability, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { notifications } from "@/lib/mail";
import { clientIp, clientAgent, rateLimit, tooMany } from "@/lib/security";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  name: z.string().trim().min(2, "Enter a department name.").max(80),
  code: z
    .string()
    .trim()
    .min(2, "Code must be at least 2 characters.")
    .max(12)
    .regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, hyphen or underscore only.")
    .transform((s) => s.toUpperCase()),
  description: z.string().trim().max(400).optional().or(z.literal("")),
});

export async function POST(req: Request) {
  try {
    const actor = requireUser(await getSession());
    requireCapability(actor, "department:create");

    const limited = await rateLimit({
      bucket: `dept-create:${actor.id}`,
      limit: 20,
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
    const { name, code, description } = parsed.data;

    const clash = await sql`
      SELECT id FROM departments WHERE lower(name) = lower(${name}) OR code = ${code} LIMIT 1
    `;
    if (clash.length) {
      return NextResponse.json(
        { error: "A department with that name or code already exists." },
        { status: 409 },
      );
    }

    const rows = await sql`
      INSERT INTO departments (name, code, description, created_by)
      VALUES (${name}, ${code}, ${description || null}, ${actor.id})
      RETURNING id, name, code, description, created_at
    `;
    const dept = rows[0];

    await audit(
      actor,
      {
        action: "department.created",
        entityType: "department",
        entityId: dept.id as string,
        summary: `Created department “${name}”`,
        metadata: { name, code },
        departmentId: dept.id as string,
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    // Notify other global admins.
    if (actor.role !== "SUPER_ADMIN") {
      const admins = await sql`
        SELECT email FROM users
        WHERE role = 'SUPER_ADMIN' AND is_active AND id <> ${actor.id}
      `;
      if (admins.length) {
        await notifications.departmentCreated(
          admins.map((a) => a.email as string),
          name,
          code,
          actor.name,
        );
      }
    }

    return NextResponse.json({ ok: true, department: dept });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[departments:create]", err);
    return NextResponse.json({ error: "Unable to create the department." }, { status: 500 });
  }
}

const updateSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(400).optional().or(z.literal("")),
  isActive: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  try {
    const actor = requireUser(await getSession());
    requireCapability(actor, "department:update");

    const body = await req.json().catch(() => null);
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input." },
        { status: 400 },
      );
    }
    const data = parsed.data;

    const rows = await sql`SELECT * FROM departments WHERE id = ${data.id} LIMIT 1`;
    if (!rows.length) return NextResponse.json({ error: "Department not found." }, { status: 404 });

    if (data.name && data.name.toLowerCase() !== String(rows[0].name).toLowerCase()) {
      const clash = await sql`
        SELECT id FROM departments WHERE lower(name) = lower(${data.name}) AND id <> ${data.id}
      `;
      if (clash.length) {
        return NextResponse.json({ error: "That department name is already in use." }, { status: 409 });
      }
    }

    await sql`
      UPDATE departments
      SET name = ${data.name ?? rows[0].name},
          description = ${data.description ?? rows[0].description},
          is_active = ${data.isActive ?? rows[0].is_active}
      WHERE id = ${data.id}
    `;

    await audit(
      actor,
      {
        action: data.isActive === false ? "department.deactivated" : "department.updated",
        entityType: "department",
        entityId: data.id,
        summary: `Updated department “${data.name ?? rows[0].name}”`,
        metadata: { ...data },
        departmentId: data.id,
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[departments:update]", err);
    return NextResponse.json({ error: "Unable to update the department." }, { status: 500 });
  }
}
