import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getDocument } from "@/lib/documents";
import { requireCapability, canDownloadDocument, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { clientIp, clientAgent } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * Streams a superseded version of a record.
 *
 *   GET /api/documents/[id]/versions/[version]/download[?view=1]
 *
 * Version numbers below the document's current version live in
 * document_versions (bytes copied there when the next version was filed).
 * Requesting the current version simply hands off to the live download
 * endpoint so there is a single source of truth for the current file.
 *
 * Authorisation is re-checked on every request: the same department scope
 * and VIEW_ONLY rules apply to history as to the current file.
 */
export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string; version: string }> },
) {
  try {
    const user = await getSession();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    requireCapability(user, "document:download");

    const { id, version } = await ctx.params;
    const wanted = Number(version);
    if (!Number.isInteger(wanted) || wanted < 1) {
      return NextResponse.json({ error: "Unknown version." }, { status: 400 });
    }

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

    // The current version is served by the live endpoint.
    if (wanted === Number(doc.version)) {
      const target = new URL(`/api/documents/${id}/download`, req.url);
      if (wantsView) target.searchParams.set("view", "1");
      return NextResponse.redirect(target, 302);
    }

    const rows = await sql`
      SELECT version, file_key, file_url, file_name, mime_type, size_bytes, content
      FROM document_versions
      WHERE document_id = ${id} AND version = ${wanted}
    `;
    if (!rows.length) {
      return NextResponse.json({ error: "Unknown version." }, { status: 404 });
    }
    const row = rows[0];

    // --- Fetch bytes ------------------------------------------------------
    let bytes: Uint8Array;

    if (row.content) {
      const c = row.content;
      bytes =
        typeof c === "string"
          ? Buffer.from(c.replace(/^\\x/, ""), "hex")
          : new Uint8Array(c as Uint8Array);
    } else if (row.file_url) {
      const token = process.env.BLOB_READ_WRITE_TOKEN;
      const res = await fetch(row.file_url as string, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        return NextResponse.json({ error: "Stored version is unavailable." }, { status: 404 });
      }
      bytes = new Uint8Array(await res.arrayBuffer());
    } else {
      return NextResponse.json(
        { error: "This version's file content is missing from storage." },
        { status: 404 },
      );
    }

    await audit(
      user,
      {
        action: wantsView ? "document.viewed" : "document.downloaded",
        entityType: "document",
        entityId: id,
        summary: `${wantsView ? "Viewed" : "Downloaded"} v${wanted} of ${doc.reference}`,
        departmentId: doc.department_id,
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    const fileName = String(row.file_name).replace(/["\\\r\n]/g, "_");

    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": String(row.mime_type) || "application/octet-stream",
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": wantsView
          ? `inline; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(String(row.file_name))}`
          : `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(String(row.file_name))}`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[documents:version-download]", err);
    return NextResponse.json({ error: "Unable to read the version." }, { status: 500 });
  }
}
