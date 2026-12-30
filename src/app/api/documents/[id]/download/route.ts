import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getDocument } from "@/lib/documents";
import { requireCapability, canDownloadDocument, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { clientIp, clientAgent } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * Streams the stored file after re-checking department scope.
 * The authorisation check happens on every single request — a shared URL
 * cannot be used to bypass RBAC.
 *
 *   ?view=1  → serve the file for on-screen viewing (Content-Disposition:
 *              inline). Permitted for every role that may read the record,
 *              including VIEW_ONLY documents.
 *   default  → serve as a download. Denied for VIEW_ONLY documents unless
 *              the caller is the uploader or administers records.
 */
export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSession();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    requireCapability(user, "document:download");

    const { id } = await ctx.params;
    const doc = await getDocument(user, id);
    if (!doc) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }

    const wantsView =
      new URL(req.url).searchParams.get("view") === "1" ||
      new URL(req.url).searchParams.get("disposition") === "inline";

    if (!wantsView && !canDownloadDocument(user, doc)) {
      return NextResponse.json(
        {
          error:
            (doc.access_level ?? "VIEW_DOWNLOAD") === "VIEW_ONLY"
              ? "This record is view only — the file cannot be downloaded."
              : "You do not have permission to download this file.",
        },
        { status: 403 },
      );
    }

    const rows = await sql`
      SELECT file_key, file_url, storage_driver, file_name, mime_type, size_bytes
      FROM documents WHERE id = ${id}
    `;
    if (!rows.length) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }
    const row = rows[0];

    // --- Fetch bytes ------------------------------------------------------
    let bytes: Uint8Array;

    if (row.storage_driver === "blob" && row.file_url) {
      const token = process.env.BLOB_READ_WRITE_TOKEN;
      const res = await fetch(row.file_url as string, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        return NextResponse.json({ error: "Stored file is unavailable." }, { status: 404 });
      }
      bytes = new Uint8Array(await res.arrayBuffer());
    } else {
      const stored = await sql`
        SELECT content FROM document_files WHERE document_id = ${id}
      `;
      if (!stored.length || !stored[0].content) {
        return NextResponse.json(
          { error: "File content is missing from storage." },
          { status: 404 },
        );
      }
      const content = stored[0].content;
      // node-pg returns BYTEA as a Buffer; some drivers return a hex string.
      bytes =
        typeof content === "string"
          ? Buffer.from(content.replace(/^\\x/, ""), "hex")
          : new Uint8Array(content as Uint8Array);
    }

    // --- Audit + counter ---------------------------------------------------
    // Only genuine downloads count; on-screen views do not inflate the figure.
    if (!wantsView) {
      await sql`UPDATE documents SET download_count = download_count + 1 WHERE id = ${id}`;
    }
    await audit(
      user,
      {
        action: wantsView ? "document.viewed" : "document.downloaded",
        entityType: "document",
        entityId: id,
        summary: wantsView ? `Viewed ${doc.reference}` : `Downloaded ${doc.reference}`,
        departmentId: doc.department_id,
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    const safeName = String(row.file_name).replace(/["\\\r\n]/g, "_");

    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": String(row.mime_type) || "application/octet-stream",
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": wantsView
          ? `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(String(row.file_name))}`
          : `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(String(row.file_name))}`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[documents:download]", err);
    return NextResponse.json({ error: "Unable to read the file." }, { status: 500 });
  }
}
