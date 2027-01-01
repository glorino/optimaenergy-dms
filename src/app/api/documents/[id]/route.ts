import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { getDocument } from "@/lib/documents";
import { requireCapability, assertDepartmentAccess, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { clientIp, clientAgent } from "@/lib/security";
import { RECYCLE_BIN_DAYS } from "@/lib/brand";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  title: z.string().trim().min(3).max(240).optional(),
  description: z.string().trim().max(2000).optional().or(z.literal("")),
  status: z.enum(["ACTIVE", "PENDING_REVIEW", "ARCHIVED", "SUPERSEDED"]).optional(),
  confidentiality: z.enum(["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"]).optional(),
  counterparty: z.string().trim().max(160).optional().or(z.literal("")),
  filingYear: z.coerce.number().int().min(2000).max(2100).optional(),
  folderId: z.string().uuid().nullish(),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
});

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSession();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    requireCapability(user, "document:update");

    const { id } = await ctx.params;
    const doc = await getDocument(user, id);
    if (!doc) return NextResponse.json({ error: "Document not found." }, { status: 404 });
    assertDepartmentAccess(user, doc.department_id);

    const body = await req.json().catch(() => null);
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input." },
        { status: 400 },
      );
    }
    const d = parsed.data;

    const sets: string[] = [];
    const params: unknown[] = [];
    const push = (col: string, val: unknown, cast = "") => {
      params.push(val);
      sets.push(`${col} = $${params.length}${cast}`);
    };

    if (d.title !== undefined) push("title", d.title);
    if (d.description !== undefined) push("description", d.description || null);
    if (d.status !== undefined) push("status", d.status);
    if (d.confidentiality !== undefined) push("confidentiality", d.confidentiality);
    if (d.counterparty !== undefined) push("counterparty", d.counterparty || null);
    if (d.filingYear !== undefined) push("filing_year", d.filingYear);
    if (d.tags !== undefined) push("tags", d.tags, "::text[]");

    // Moving between folders — the folder must be in the same department.
    if (d.folderId !== undefined) {
      if (d.folderId) {
        const folderRows = await sql`
          SELECT id FROM folders
          WHERE id = ${d.folderId} AND department_id = ${doc.department_id}
        `;
        if (!folderRows.length) {
          return NextResponse.json(
            { error: "That folder does not belong to this document's department." },
            { status: 400 },
          );
        }
      }
      push("folder_id", d.folderId ?? null);
    }

    if (d.status === "ARCHIVED") push("archived_at", new Date().toISOString());

    if (!sets.length) return NextResponse.json({ ok: true, unchanged: true });

    params.push(id);
    const { neon } = await import("@neondatabase/serverless");
    const run = neon(process.env.DATABASE_URL!);
    await run(`UPDATE documents SET ${sets.join(", ")} WHERE id = $${params.length}`, params);

    await audit(
      user,
      {
        action: d.status === "ARCHIVED" ? "document.archived" : "document.updated",
        entityType: "document",
        entityId: id,
        summary: `Updated ${doc.reference}`,
        metadata: { ...d },
        departmentId: doc.department_id,
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[documents:update]", err);
    return NextResponse.json({ error: "Unable to update the document." }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSession();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    requireCapability(user, "document:delete");

    const { id } = await ctx.params;
    const doc = await getDocument(user, id);
    if (!doc) return NextResponse.json({ error: "Document not found." }, { status: 404 });
    assertDepartmentAccess(user, doc.department_id);

    // Soft delete: the record moves to the Recycle Bin for 30 days and is
    // then moved automatically to the permanent Archive. Bytes are retained
    // the whole time, so nothing is ever lost.
    const graceDays = RECYCLE_BIN_DAYS;
    const rows = await sql`
      UPDATE documents
         SET deleted_at = now(),
             deleted_by = ${user.id},
             purge_after = now() + (${graceDays} || ' days')::interval
       WHERE id = ${id} AND deleted_at IS NULL
       RETURNING reference
    `;
    if (!rows.length) {
      return NextResponse.json({ error: "That document is already in the Recycle Bin." }, { status: 409 });
    }

    await audit(
      user,
      {
        action: "document.deleted",
        entityType: "document",
        entityId: id,
        summary: `Moved ${doc.reference} to the Recycle Bin (auto-archive in ${graceDays} days)`,
        metadata: { title: doc.title, year: doc.filing_year, graceDays },
        departmentId: doc.department_id,
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    return NextResponse.json({
      ok: true,
      message: `Moved to the Recycle Bin — restorable for ${graceDays} days.`,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[documents:delete]", err);
    return NextResponse.json({ error: "Unable to delete the document." }, { status: 500 });
  }
}
