import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getSession } from "@/lib/auth";
import { getDocument } from "@/lib/documents";
import { canEditDocument, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";
import { clientIp, clientAgent, rateLimit, tooMany } from "@/lib/security";
import {
  assertValidFile, storeFile, buildObjectKey, sha256, extensionFor,
  UploadError, MAX_UPLOAD_BYTES,
} from "@/lib/storage";

export const dynamic = "force-dynamic";

/**
 * File a new version of an existing record.
 *
 * The outgoing file is archived into document_versions (immutable history)
 * before the new bytes overwrite the live row, so every superseded version
 * stays downloadable. Anyone who may edit the record may version it.
 *
 *   POST multipart/form-data: file (required), note (optional change note)
 */
export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSession();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const { id } = await ctx.params;
    const doc = await getDocument(user, id);
    if (!doc) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }
    if (!canEditDocument(user, doc)) {
      return NextResponse.json(
        { error: "You do not have permission to update this record." },
        { status: 403 },
      );
    }

    const limited = await rateLimit({
      bucket: `doc-version:${user.id}`,
      limit: 30,
      windowSeconds: 300,
    });
    if (!limited.allowed) return tooMany(limited.resetAt);

    const contentType = req.headers.get("content-type") ?? "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json({ error: "Expected a multipart form upload." }, { status: 415 });
    }

    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Choose a file to upload." }, { status: 400 });
    }
    const note = String(form.get("note") ?? "").trim().slice(0, 500);

    assertValidFile({ name: file.name, type: file.type, size: file.size });
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: "File exceeds the maximum allowed size." }, { status: 413 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const digest = sha256(bytes);
    const mime = file.type || "application/octet-stream";

    // Lock the row so two concurrent version uploads cannot race.
    const rows = await sql`
      SELECT version, file_key, file_url, storage_driver, file_name, mime_type,
             size_bytes, sha256, department_id, filing_year, title, reference
      FROM documents
      WHERE id = ${id}
      FOR UPDATE
    `;
    if (!rows.length) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }
    const cur = rows[0];
    const outgoing = Number(cur.version);
    const nextV = outgoing + 1;

    // --- 1. Archive the outgoing file (bytes + metadata) -------------------
    let oldContent: Buffer | null = null;
    if (cur.storage_driver !== "blob") {
      const stored = await sql`
        SELECT content FROM document_files WHERE document_id = ${id}
      `;
      if (stored.length && stored[0].content) {
        const c = stored[0].content;
        oldContent =
          typeof c === "string"
            ? Buffer.from(c.replace(/^\\x/, ""), "hex")
            : Buffer.from(c as Uint8Array);
      }
    }

    await sql`
      INSERT INTO document_versions
        (document_id, version, file_key, file_url, file_name, mime_type,
         size_bytes, sha256, note, created_by, content)
      VALUES
        (${id}, ${outgoing}, ${cur.file_key}, ${cur.file_url},
         ${cur.file_name}, ${cur.mime_type}, ${cur.size_bytes}, ${cur.sha256},
         ${note || null}, ${user.id}, ${oldContent})
    `;

    // --- 2. Store the new file and repoint the document --------------------
    const ext = extensionFor(mime, file.name);
    const objectKey = buildObjectKey(
      cur.department_id as string,
      Number(cur.filing_year),
      randomBytes(16).toString("hex"),
      ext,
    );

    try {
      const stored = await storeFile({ key: objectKey, bytes, mime, documentId: id });
      await sql`
        UPDATE documents
           SET version = ${nextV},
               file_key = ${objectKey},
               file_url = ${stored.url ?? null},
               storage_driver = ${stored.driver},
               file_name = ${file.name.slice(0, 240)},
               mime_type = ${mime},
               size_bytes = ${file.size},
               sha256 = ${digest},
               updated_at = now()
         WHERE id = ${id}
      `;
    } catch (err) {
      // Roll the archive row back so history never references a failed upload.
      await sql`
        DELETE FROM document_versions WHERE document_id = ${id} AND version = ${outgoing}
      `.catch(() => undefined);
      if (oldContent) {
        await sql`
          UPDATE document_files SET content = ${oldContent} WHERE document_id = ${id}
        `.catch(() => undefined);
      }
      throw err;
    }

    // --- 3. Audit + in-app notification (best-effort) ----------------------
    await audit(
      user,
      {
        action: "document.version_added",
        entityType: "document",
        entityId: id,
        summary: `Filed version v${nextV} of ${cur.reference} — ${file.name}`,
        metadata: { version: nextV, superseded: outgoing, sha256: digest, size: file.size },
        departmentId: cur.department_id as string,
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    await createNotification(user, {
      title: "Record updated",
      body: `${user.name} filed v${nextV} of “${doc.title}” (${doc.reference}).`,
      departmentIds: [doc.department_id],
    }).catch(() => undefined);

    return NextResponse.json({ ok: true, version: nextV });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof UploadError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[documents:version]", err);
    return NextResponse.json(
      { error: "The new version could not be saved. Please try again." },
      { status: 500 },
    );
  }
}
