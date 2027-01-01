import { NextResponse } from "next/server";
import { z } from "zod";
import { randomBytes } from "crypto";
import { getSession, hashPassword } from "@/lib/auth";
import { requireUser, requireCapability, assertDepartmentAccess, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { notifications } from "@/lib/mail";
import { createNotification } from "@/lib/notifications";
import { clientIp, clientAgent, rateLimit, tooMany } from "@/lib/security";
import {
  assertValidFile, storeFile, buildObjectKey, sha256, extensionFor,
  UploadError, effectiveDriver, MAX_UPLOAD_BYTES,
} from "@/lib/storage";
import { DOCUMENT_TYPES, PRODUCTS } from "@/lib/brand";

export const dynamic = "force-dynamic";

const metaSchema = z.object({
  title: z.string().trim().min(3, "Give the document a title of at least 3 characters.").max(240),
  description: z.string().trim().max(2000).optional().or(z.literal("")),
  documentType: z.enum(DOCUMENT_TYPES.map((t) => t.value) as [string, ...string[]]),
  product: z.enum(PRODUCTS.map((p) => p.value) as [string, ...string[]]),
  departmentId: z.string().uuid("Select a department."),
  filingYear: z.coerce.number().int().min(2000).max(2100),
  filingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.").optional().or(z.literal("")),
  counterparty: z.string().trim().max(160).optional().or(z.literal("")),
  status: z.enum(["ACTIVE", "PENDING_REVIEW", "ARCHIVED"]).optional(),
  confidentiality: z.enum(["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"]).optional(),
  accessLevel: z.enum(["VIEW_ONLY", "VIEW_DOWNLOAD"]).optional(),
  folderId: z.string().uuid().optional().or(z.literal("")),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
});

/** Generate a human-friendly reference: OPT/{DEPT}/{TYPE}/{YYYY}/{SEQ} */
async function nextReference(deptCode: string, year: number, typeCode: string): Promise<string> {
  const prefix = `OPT/${deptCode}/${typeCode}/${year}`;
  const rows = await sql`
    SELECT count(*)::int AS c FROM documents
    WHERE reference LIKE ${prefix + "/%"}
  `;
  const seq = String((rows[0]?.c ?? 0) + 1).padStart(4, "0");
  return `${prefix}/${seq}`;
}

export async function POST(req: Request) {
  try {
    const actor = requireUser(await getSession());
    requireCapability(actor, "document:create");

    const ip = clientIp(req.headers);
    const limited = await rateLimit({
      bucket: `doc-upload:${actor.id}`,
      limit: 40,
      windowSeconds: 300,
    });
    if (!limited.allowed) return tooMany(limited.resetAt);

    const contentType = req.headers.get("content-type") ?? "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json({ error: "Expected a multipart form upload." }, { status: 415 });
    }

    const form = await req.formData();

    // --- Validate metadata -------------------------------------------------
    const rawMeta: Record<string, unknown> = {};
    for (const key of ["title", "description", "documentType", "product", "departmentId",
                       "filingYear", "filingDate", "counterparty", "status",
                       "confidentiality", "accessLevel", "folderId"]) {
      const v = form.get(key);
      if (v !== null && v !== "") rawMeta[key] = v;
    }
    const tagsRaw = form.get("tags");
    if (tagsRaw) {
      rawMeta.tags = String(tagsRaw)
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 15);
    }

    const parsed = metaSchema.safeParse(rawMeta);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid document details." },
        { status: 400 },
      );
    }
    const meta = parsed.data;

    // --- Department scoping -----------------------------------------------
    assertDepartmentAccess(actor, meta.departmentId);

    const deptRows = await sql`
      SELECT id, name, code FROM departments WHERE id = ${meta.departmentId} AND is_active
    `;
    if (!deptRows.length) {
      return NextResponse.json({ error: "Department not found or inactive." }, { status: 404 });
    }
    const dept = deptRows[0];

    // --- Folder (optional — must live in the same department) ---------------
    let folderId: string | null = null;
    if (meta.folderId) {
      const folderRows = await sql`
        SELECT id FROM folders
        WHERE id = ${meta.folderId} AND department_id = ${meta.departmentId}
      `;
      if (!folderRows.length) {
        return NextResponse.json(
          { error: "That folder does not belong to the selected department." },
          { status: 400 },
        );
      }
      folderId = meta.folderId;
    }

    // --- File ---------------------------------------------------------------
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Choose a file to upload." }, { status: 400 });
    }

    assertValidFile({ name: file.name, type: file.type, size: file.size });
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: "File exceeds the maximum allowed size." }, { status: 413 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const digest = sha256(bytes);
    const ext = extensionFor(file.type || "application/octet-stream", file.name);
    const objectKey = buildObjectKey(meta.departmentId, meta.filingYear, randomBytes(16).toString("hex"), ext);

    // --- Persist ------------------------------------------------------------
    // The document row comes first: the Postgres storage driver keys the stored
    // bytes off this id (document_files.document_id).
    const reference = await nextReference(dept.code as string, meta.filingYear, meta.documentType);
    const driver = effectiveDriver();

    const rows = await sql`
      INSERT INTO documents
        (reference, title, description, document_type, product, department_id,
         filing_year, filing_date, counterparty, status, confidentiality, access_level, tags,
         folder_id,
         file_key, file_url, storage_driver, file_name, mime_type, size_bytes,
         sha256, uploaded_by)
      VALUES
        (${reference}, ${meta.title}, ${meta.description || null},
         ${meta.documentType}, ${meta.product}, ${meta.departmentId},
         ${meta.filingYear},
         ${meta.filingDate || new Date().toISOString().slice(0, 10)},
         ${meta.counterparty || null}, ${meta.status ?? "ACTIVE"},
         ${meta.confidentiality ?? "INTERNAL"},
         ${meta.accessLevel ?? "VIEW_DOWNLOAD"},
         ${meta.tags ?? []}::text[],
         ${folderId},
         ${objectKey}, ${null}, ${driver},
         ${file.name.slice(0, 240)}, ${file.type || "application/octet-stream"},
         ${file.size}, ${digest}, ${actor.id})
      RETURNING id, reference, title, filing_year
    `;
    const doc = rows[0];

    // --- Store the file bytes ----------------------------------------------
    try {
      const stored = await storeFile({
        key: objectKey,
        bytes,
        mime: file.type || "application/octet-stream",
        documentId: doc.id as string,
      });
      if (stored.url) {
        await sql`UPDATE documents SET file_url = ${stored.url} WHERE id = ${doc.id}`;
      }
    } catch (err) {
      // Never leave a document row pointing at bytes we failed to store.
      await sql`DELETE FROM documents WHERE id = ${doc.id}`.catch(() => undefined);
      throw err;
    }

    await audit(
      actor,
      {
        action: "document.uploaded",
        entityType: "document",
        entityId: doc.id as string,
        summary: `Filed ${reference} — ${meta.title}`,
        metadata: {
          reference, type: meta.documentType, product: meta.product,
          year: meta.filingYear, size: file.size, sha256: digest,
          accessLevel: meta.accessLevel ?? "VIEW_DOWNLOAD",
        },
        departmentId: meta.departmentId,
      },
      { ip, userAgent: clientAgent(req.headers) },
    );

    // --- Notify the department (best-effort) --------------------------------
    // In-app bell first — it works even when SMTP is unavailable, so the
    // paperless workflow never depends on email delivery.
    await createNotification(actor, {
      title: "New record filed",
      body: `${actor.name} filed “${meta.title}” (${reference}) in ${dept.name}.`,
      departmentIds: [meta.departmentId],
    }).catch(() => undefined);

    const recipients = await sql`
      SELECT email FROM users
      WHERE department_id = ${meta.departmentId}
        AND is_active
        AND id <> ${actor.id}
        AND role IN ('SUPER_ADMIN','MANAGER','DEPARTMENT_ADMIN','STAFF')
      LIMIT 25
    `;
    if (recipients.length) {
      await notifications.documentUploaded(
        recipients.map((r) => r.email as string),
        actor.name,
        meta.title,
        reference,
        dept.name as string,
        meta.filingYear,
      ).catch(() => {});
    }

    return NextResponse.json({
      ok: true,
      document: { id: doc.id, reference: doc.reference, title: doc.title },
      redirect: `/documents/${doc.id}`,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof UploadError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[documents:create]", err);
    return NextResponse.json(
      { error: "The upload failed. Please try again." },
      { status: 500 },
    );
  }
}
