import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { canDeleteDocument, AuthError } from "@/lib/rbac";
import { canSeeArchive } from "@/lib/brand";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { clientIp, clientAgent } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * Restore a document back to its parent folder (department listing).
 *
 *   Recycle Bin → anyone who may delete inside that department
 *   Archive     → Super Admin only (the archive is permanent until restored)
 */
export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSession();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

    const { id } = await ctx.params;
    const rows = await sql`
      SELECT id, reference, title, department_id, filing_year,
             deleted_at, purged_at
      FROM documents WHERE id = ${id}
    `;
    if (!rows.length) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }
    const doc = rows[0];

    if (!doc.deleted_at) {
      return NextResponse.json({ error: "That document is not in the Recycle Bin." }, { status: 409 });
    }

    // From the permanent Archive only the Super Admin may restore.
    if (doc.purged_at && !canSeeArchive(user.role)) {
      return NextResponse.json(
        { error: "Only a Super Admin can restore from the permanent Archive." },
        { status: 403 },
      );
    }

    if (!canDeleteDocument(user, { department_id: String(doc.department_id) })) {
      return NextResponse.json(
        { error: "You do not have permission to restore in that department." },
        { status: 403 },
      );
    }

    const fromArchive = !!doc.purged_at;
    await sql`
      UPDATE documents
         SET deleted_at = NULL, deleted_by = NULL, purge_after = NULL, purged_at = NULL
       WHERE id = ${id}
    `;

    await audit(
      user,
      {
        action: fromArchive ? "document.restored_from_archive" : "document.restored",
        entityType: "document",
        entityId: id,
        summary: fromArchive
          ? `Restored ${doc.reference} from the permanent Archive`
          : `Restored ${doc.reference} from the Recycle Bin`,
        metadata: { title: doc.title, from: fromArchive ? "archive" : "recycle_bin" },
        departmentId: String(doc.department_id),
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    return NextResponse.json({ ok: true, message: `Restored ${doc.reference} to its folder.` });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[documents:restore]", err);
    return NextResponse.json({ error: "Unable to restore the document." }, { status: 500 });
  }
}
