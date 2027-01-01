import "server-only";
import { sql } from "./db";
import type { SessionUser } from "./auth";
import { AuthError, assertDepartmentAccess, requireCapability } from "./rbac";
import { getDocument } from "./documents";

// ---------------------------------------------------------------------------
// Digital signatures.
//
//   • `signatures`          — one reusable signature per user
//   • `document_signatures` — immutable attestations stamped onto a record
//
// Images arrive as PNG data URLs from the signature pad; they are decoded to
// bytes here, size-checked, and stored as BYTEA. Rows in
// `document_signatures` are never updated or deleted by the application: a
// signature must not be rewritable, or it proves nothing.
// ---------------------------------------------------------------------------

export type SavedSignature = {
  id: string;
  image: string; // PNG data URL
  source: "DRAWN" | "UPLOADED";
  updatedAt: string;
};

export type DocumentSignature = {
  id: string;
  documentId: string;
  userId: string | null;
  signerName: string;
  signerRole: string;
  image: string; // PNG data URL
  source: "DRAWN" | "UPLOADED";
  note: string | null;
  ip: string | null;
  signedAt: string;
};

/** Signatures are small PNGs; keep a hard ceiling well under the body limits. */
export const MAX_SIGNATURE_BYTES = 400 * 1024;

const DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/;

/** Validate + decode a data URL from the signature pad. */
export function decodeSignatureDataUrl(dataUrl: string): { bytes: Buffer; mime: string } {
  const match = DATA_URL_RE.exec(dataUrl.trim());
  if (!match) {
    throw new AuthError("The signature must be a PNG, JPEG or WebP image.", 400);
  }
  const mime = `image/${match[1] === "jpeg" ? "jpeg" : match[1]}`;
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length) throw new AuthError("The signature is empty.", 400);
  if (bytes.length > MAX_SIGNATURE_BYTES) {
    throw new AuthError(
      `That signature is too large (${Math.round(bytes.length / 1024)} KB). Keep it under ${MAX_SIGNATURE_BYTES / 1024} KB.`,
      413,
    );
  }
  return { bytes, mime };
}

const toDataUrl = (bytes: unknown, mime: string) => {
  const buf = Buffer.isBuffer(bytes)
    ? bytes
    : typeof bytes === "string"
      ? Buffer.from(bytes.startsWith("\\x") ? bytes.slice(2) : bytes, "hex")
      : Buffer.from(bytes as Uint8Array);
  return `data:${mime};base64,${buf.toString("base64")}`;
};

/** The signed-in user's saved signature, if they have one. */
export async function getSavedSignature(userId: string): Promise<SavedSignature | null> {
  const rows = (await sql`
    SELECT id, image, mime, source, updated_at
    FROM signatures WHERE user_id = ${userId}`) as Array<{
    id: string;
    image: Uint8Array | string;
    mime: string;
    source: "DRAWN" | "UPLOADED";
    updated_at: string;
  }>;
  if (!rows.length) return null;
  const r = rows[0];
  return {
    id: r.id,
    image: toDataUrl(r.image, r.mime),
    source: r.source,
    updatedAt: String(r.updated_at),
  };
}

/** Create or replace the user's saved signature. */
export async function saveSignature(
  user: SessionUser,
  input: { image: string; source: "DRAWN" | "UPLOADED" },
): Promise<SavedSignature> {
  const { bytes, mime } = decodeSignatureDataUrl(input.image);
  const source = input.source === "UPLOADED" ? "UPLOADED" : "DRAWN";

  const rows = (await sql`
    INSERT INTO signatures (user_id, image, mime, source)
    VALUES (${user.id}, ${bytes}, ${mime}, ${source})
    ON CONFLICT (user_id)
    DO UPDATE SET image = EXCLUDED.image, mime = EXCLUDED.mime,
                  source = EXCLUDED.source, updated_at = now()
    RETURNING id, mime, source, updated_at`) as Array<{
    id: string;
    mime: string;
    source: "DRAWN" | "UPLOADED";
    updated_at: string;
  }>;

  return {
    id: rows[0].id,
    image: input.image,
    source: rows[0].source,
    updatedAt: String(rows[0].updated_at),
  };
}

/**
 * Stamp a signature onto a document. Anyone who can open the record may sign
 * it — the signature is that person's attestation, not an edit of content.
 */
export async function signDocument(
  user: SessionUser,
  documentId: string,
  input: { image: string; source: "DRAWN" | "UPLOADED"; note?: string; ip?: string; userAgent?: string },
): Promise<DocumentSignature> {
  const doc = await getDocument(user, documentId);
  if (!doc) throw new AuthError("Document not found.", 404);
  assertDepartmentAccess(user, doc.department_id ?? null);
  requireCapability(user, "document:read");

  const { bytes, mime } = decodeSignatureDataUrl(input.image);
  const source = input.source === "UPLOADED" ? "UPLOADED" : "DRAWN";
  const note = input.note?.trim() ? input.note.trim().slice(0, 300) : null;

  const rows = (await sql`
    INSERT INTO document_signatures
      (document_id, user_id, signer_name, signer_role, image, mime, source, note, ip, user_agent)
    VALUES (${documentId}, ${user.id}, ${user.name}, ${user.role}, ${bytes}, ${mime},
            ${source}, ${note}, ${input.ip ?? null}, ${input.userAgent ?? null})
    RETURNING id, document_id, user_id, signer_name, signer_role, source, note, ip, signed_at`) as Array<{
    id: string;
    document_id: string;
    user_id: string | null;
    signer_name: string;
    signer_role: string;
    source: "DRAWN" | "UPLOADED";
    note: string | null;
    ip: string | null;
    signed_at: string;
  }>;

  const r = rows[0];
  return {
    id: r.id,
    documentId: r.document_id,
    userId: r.user_id,
    signerName: r.signer_name,
    signerRole: r.signer_role,
    image: input.image,
    source: r.source,
    note: r.note,
    ip: r.ip,
    signedAt: String(r.signed_at),
  };
}

/** Every signature on a document, newest first. */
export async function listDocumentSignatures(documentId: string): Promise<DocumentSignature[]> {
  const rows = (await sql`
    SELECT id, document_id, user_id, signer_name, signer_role, image, mime,
           source, note, ip, signed_at
    FROM document_signatures
    WHERE document_id = ${documentId}
    ORDER BY signed_at DESC`) as Array<{
    id: string;
    document_id: string;
    user_id: string | null;
    signer_name: string;
    signer_role: string;
    image: Uint8Array | string;
    mime: string;
    source: "DRAWN" | "UPLOADED";
    note: string | null;
    ip: string | null;
    signed_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    documentId: r.document_id,
    userId: r.user_id,
    signerName: r.signer_name,
    signerRole: r.signer_role,
    image: toDataUrl(r.image, r.mime),
    source: r.source,
    note: r.note,
    ip: r.ip,
    signedAt: String(r.signed_at),
  }));
}
