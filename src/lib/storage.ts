import "server-only";
import { createHash } from "crypto";
import { env } from "./env";
import { sql } from "./db";

// ---------------------------------------------------------------------------
// Storage abstraction.
//
// Vercel's filesystem is ephemeral — writes to /tmp vanish between invocations
// — so uploaded documents must live outside the build container.
//
//   driver = "postgres"  → bytes stored in Postgres (default, zero config)
//   driver = "blob"      → Vercel Blob (recommended once files get large)
//
// Select with STORAGE_DRIVER. Everything above this module is driver-agnostic.
// ---------------------------------------------------------------------------

export type StorageDriver = "postgres" | "blob";

export const storageDriver: StorageDriver =
  process.env.STORAGE_DRIVER === "blob" ? "blob" : "postgres";

/**
 * The driver that will actually be used. Blob falls back to Postgres when the
 * upload token is missing, so the document row must record the real choice.
 */
export function effectiveDriver(): StorageDriver {
  if (storageDriver === "blob" && process.env.BLOB_READ_WRITE_TOKEN) return "blob";
  return "postgres";
}

export const MAX_UPLOAD_BYTES = env.MAX_UPLOAD_MB * 1024 * 1024;

const ALLOWED_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/tiff",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
  "text/plain",
  "text/csv",
  "application/zip",
]);

const EXT_BY_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/tiff": "tiff",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/msword": "doc",
  "application/vnd.ms-excel": "xls",
  "application/vnd.ms-powerpoint": "ppt",
  "text/plain": "txt",
  "text/csv": "csv",
  "application/zip": "zip",
};

export class UploadError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
    this.name = "UploadError";
  }
}

export function assertValidFile(file: { name: string; type: string; size: number }): void {
  if (!file.size) throw new UploadError("The selected file is empty.");
  if (file.size > MAX_UPLOAD_BYTES)
    throw new UploadError(
      `File is ${formatBytes(file.size)}. The maximum allowed size is ${env.MAX_UPLOAD_MB} MB.`,
      413,
    );
  // Some browsers report an empty MIME type — fall back to extension.
  const mime = file.type || guessMimeFromName(file.name);
  if (!ALLOWED_MIME.has(mime))
    throw new UploadError(
      `File type “${mime || "unknown"}” is not permitted. Allowed: PDF, images, Office documents, CSV, TXT, ZIP.`,
      415,
    );
}

function guessMimeFromName(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
    webp: "image/webp", tif: "image/tiff", tiff: "image/tiff",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    txt: "text/plain", csv: "text/csv", zip: "application/zip",
  };
  return map[ext] ?? "";
}

export function extensionFor(mime: string, fileName: string): string {
  if (EXT_BY_MIME[mime]) return EXT_BY_MIME[mime];
  return fileName.split(".").pop()?.toLowerCase() ?? "bin";
}

export function sha256(buf: Uint8Array | Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 10 ? 0 : 1)} ${units[i]}`;
}

/** Deterministic object key: dept/year/month/uuid.ext */
export function buildObjectKey(departmentId: string, year: number, uuid: string, ext: string): string {
  const month = String(new Date().getMonth() + 1).padStart(2, "0");
  return `documents/${departmentId}/${year}/${month}/${uuid}.${ext}`;
}

export interface StoredFile {
  driver: StorageDriver;
  key: string;
  url: string | null;
}

export interface StoreParams {
  key: string;
  bytes: Uint8Array;
  mime: string;
  /**
   * The document the bytes belong to. The Postgres driver stores content in
   * document_files, whose primary key is this id — so the document row must
   * exist before the file is written.
   */
  documentId: string;
}

/**
 * Persist bytes and return the storage locator for the document row.
 * Throws UploadError so the caller can roll the document row back.
 */
export async function storeFile(params: StoreParams): Promise<StoredFile> {
  if (effectiveDriver() === "blob") {
    return storeBlob(params);
  }
  return storePostgres(params);
}

/**
 * Default driver: bytes live in Postgres (document_files.content, BYTEA).
 * Zero configuration, and it survives Vercel's ephemeral filesystem.
 */
async function storePostgres(params: StoreParams): Promise<StoredFile> {
  try {
    // Buffer (not a bare Uint8Array) so the driver binds it as bytea.
    await sql`
      INSERT INTO document_files (document_id, content)
      VALUES (${params.documentId}, ${Buffer.from(params.bytes)})
      ON CONFLICT (document_id) DO UPDATE SET content = EXCLUDED.content
    `;
  } catch (err) {
    console.error("[storage] postgres write failed", err);
    throw new UploadError("The file could not be stored. Please try again.", 502);
  }
  return { driver: "postgres", key: params.key, url: null };
}

/**
 * Vercel Blob — used when STORAGE_DRIVER=blob and BLOB_READ_WRITE_TOKEN is set.
 * The row keeps only the key; bytes live in Blob storage.
 */
async function storeBlob(params: StoreParams): Promise<StoredFile> {
  const token = process.env.BLOB_READ_WRITE_TOKEN!;
  const res = await fetch(`https://blob.vercel-storage.com/${params.key}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "x-api-version": "10",
      "x-content-type": params.mime,
      "x-add-random-suffix": "0",
    },
    body: new Blob([params.bytes as unknown as BlobPart], { type: params.mime }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new UploadError(`Storage upload failed (${res.status}): ${text}`, 502);
  }
  const data = (await res.json()) as { url: string };
  return { driver: "blob", key: params.key, url: data.url };
}

export async function deleteFile(key: string, driver: StorageDriver, url?: string | null): Promise<void> {
  if (driver === "blob" && url && process.env.BLOB_READ_WRITE_TOKEN) {
    await fetch(url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}`, "x-api-version": "10" },
    }).catch(() => undefined);
  }
  // Postgres-backed blobs are removed with their row via ON DELETE CASCADE.
}
