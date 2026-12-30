import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireUser, requireCapability, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { clientIp, clientAgent } from "@/lib/security";

export const dynamic = "force-dynamic";

/** Deactivate a department. Never hard-deletes: documents reference it. */
export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const actor = requireUser(await getSession());
    requireCapability(actor, "department:delete");

    const { id } = await ctx.params;

    const rows = await sql`SELECT id, name FROM departments WHERE id = ${id} LIMIT 1`;
    if (!rows.length) return NextResponse.json({ error: "Department not found." }, { status: 404 });

    await sql`UPDATE departments SET is_active = FALSE WHERE id = ${id}`;

    await audit(
      actor,
      {
        action: "department.deactivated",
        entityType: "department",
        entityId: id,
        summary: `Deactivated department “${rows[0].name}”`,
        departmentId: id,
      },
      { ip: clientIp(_req.headers), userAgent: clientAgent(_req.headers) },
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[departments:delete]", err);
    return NextResponse.json({ error: "Unable to deactivate the department." }, { status: 500 });
  }
}
