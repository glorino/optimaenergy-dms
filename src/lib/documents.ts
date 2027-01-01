import "server-only";
import { sql } from "./db";
import type { SessionUser } from "./auth";
import { departmentScope } from "./rbac";

// ---------------------------------------------------------------------------
// Document queries — every entry point applies department scoping so that a
// staff user can never read outside their own department.
// ---------------------------------------------------------------------------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * SQL predicate limiting rows to the departments the caller may see.
 *
 * The id always comes from the authenticated session, but it is validated
 * anyway: an unvalidated value must never be interpolated into SQL. Anything
 * that is not a UUID can only mean "nothing visible".
 */
function scopeFragment(scope: { all: boolean; ids: string[] }, column = "department_id"): string {
  if (scope.all) return "TRUE";
  const id = scope.ids[0];
  if (!id || !UUID_RE.test(String(id))) return "FALSE";
  return `${column} = '${String(id)}'`;
}

export interface DocumentRow {
  id: string;
  reference: string;
  title: string;
  description: string | null;
  document_type: string;
  product: string;
  department_id: string;
  department_name: string;
  folder_id: string | null;
  folder_name: string | null;
  filing_year: number;
  filing_date: string;
  period_start: string | null;
  period_end: string | null;
  counterparty: string | null;
  status: string;
  confidentiality: string;
  access_level: string;
  tags: string[];
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string | null;
  version: number;
  download_count: number;
  uploader_name: string | null;
  uploaded_by: string | null;
  deleted_at: string | null;
  deleted_by: string | null;
  purge_after: string | null;
  purged_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentFilters {
  year?: number | null;
  departmentId?: string | null;
  type?: string | null;
  product?: string | null;
  status?: string | null;
  q?: string;
  page?: number;
  pageSize?: number;
  sort?: "newest" | "oldest" | "title" | "year";
  /** Browse one folder — sub-folders are included automatically. */
  folderId?: string | null;
  /** `null` = only documents with no folder (the "Unfiled" bucket). */
  folderIds?: string[] | null;
  /** Only records with no folder. */
  unfiled?: boolean;
}

export interface Paged<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

function buildWhere(user: SessionUser, f: DocumentFilters) {
  const scope = departmentScope(user);
  const clauses: string[] = [];
  const params: unknown[] = [];
  const push = (sqlFragment: string, value: unknown) => {
    params.push(value);
    clauses.push(sqlFragment.replace("?", `$${params.length}`));
  };

  if (!scope.all) {
    if (!scope.ids.length) return { where: "FALSE", params };
    push("d.department_id = ?", scope.ids[0]);
  }

  // Recycle-bin and archive records never appear in normal listings.
  clauses.push("d.deleted_at IS NULL AND d.purged_at IS NULL");

  if (f.year) push("d.filing_year = ?", f.year);
  if (f.departmentId) push("d.department_id = ?", f.departmentId);
  if (f.type) push("d.document_type = ?", f.type);
  if (f.product) push("d.product = ?", f.product);
  if (f.status) push("d.status = ?", f.status);
  if (f.unfiled) {
    clauses.push("d.folder_id IS NULL");
  } else if (f.folderIds) {
    if (!f.folderIds.length) clauses.push("FALSE");
    else push("d.folder_id = ANY(?)", f.folderIds);
  }
  if (f.q && f.q.trim()) {
    params.push(`%${f.q.trim().replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
    const i = params.length;
    clauses.push(
      `(d.title ILIKE $${i} OR d.reference ILIKE $${i} OR d.counterparty ILIKE $${i} ` +
        `OR d.description ILIKE $${i} OR array_to_string(d.tags,' ') ILIKE $${i} ` +
        // Any folder in the record's path matches, not just the leaf folder:
        // searching a parent folder should surface what is filed beneath it.
        `OR EXISTS (` +
        `WITH RECURSIVE anc AS (` +
        `  SELECT id, name, parent_id FROM folders WHERE id = d.folder_id` +
        `  UNION ALL` +
        `  SELECT f.id, f.name, f.parent_id FROM folders f JOIN anc a ON f.id = a.parent_id` +
        `) SELECT 1 FROM anc WHERE anc.name ILIKE $${i}))`,
    );
  }

  return {
    where: clauses.length ? clauses.join(" AND ") : "TRUE",
    params,
  };
}

const ORDER_BY: Record<NonNullable<DocumentFilters["sort"]>, string> = {
  newest: "d.created_at DESC",
  oldest: "d.created_at ASC",
  title: "d.title ASC",
  year: "d.filing_year DESC, d.created_at DESC",
};

/** The folder plus every folder beneath it (so browsing a folder is inclusive). */
export async function descendantFolderIds(folderId: string): Promise<string[]> {
  if (!UUID_RE.test(folderId)) return [];
  const { neon } = await import("@neondatabase/serverless");
  const run = neon(process.env.DATABASE_URL!);
  const rows = await run(
    `WITH RECURSIVE tree AS (
       SELECT id FROM folders WHERE id = $1
       UNION ALL
       SELECT f.id FROM folders f JOIN tree t ON f.parent_id = t.id
     )
     SELECT id::text AS id FROM tree`,
    [folderId],
  );
  return (rows as Array<{ id: string }>).map((r) => r.id);
}

export async function listDocuments(
  user: SessionUser,
  filters: DocumentFilters = {},
): Promise<Paged<DocumentRow>> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  // Browsing a folder also shows everything filed in its sub-folders.
  const resolved: DocumentFilters = { ...filters };
  if (resolved.folderId) {
    resolved.folderIds = await descendantFolderIds(resolved.folderId);
    resolved.unfiled = false;
  }

  const { where, params } = buildWhere(user, resolved);
  const order = ORDER_BY[filters.sort ?? "newest"];

  // Parameterised raw SQL — Neon HTTP driver accepts positional params.
  const { neon } = await import("@neondatabase/serverless");
  const run = neon(process.env.DATABASE_URL!);

  const countRows = await run(
    `SELECT count(*)::int AS total FROM documents d
     LEFT JOIN folders fol ON fol.id = d.folder_id
     WHERE ${where}`,
    params,
  );

  const rows = await run(
    `SELECT d.id, d.reference, d.title, d.description, d.document_type, d.product,
            d.department_id, dep.name AS department_name, d.filing_year,
            d.folder_id, fol.name AS folder_name,
            d.filing_date::text AS filing_date, d.period_start::text AS period_start,
            d.period_end::text AS period_end, d.counterparty, d.status,
            d.confidentiality, d.access_level, d.tags, d.file_name, d.mime_type,
            d.size_bytes, d.sha256, d.version, d.download_count, u.name AS uploader_name,
            d.uploaded_by, d.deleted_at, d.deleted_by, d.purge_after, d.purged_at,
            d.created_at, d.updated_at
     FROM documents d
     JOIN departments dep ON dep.id = d.department_id
     LEFT JOIN folders fol ON fol.id = d.folder_id
     LEFT JOIN users u ON u.id = d.uploaded_by
     WHERE ${where}
     ORDER BY ${order}
     LIMIT ${pageSize} OFFSET ${offset}`,
    params,
  );

  const total = (countRows[0]?.total as number) ?? 0;
  return {
    rows: rows as unknown as DocumentRow[],
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getDocument(user: SessionUser, id: string): Promise<DocumentRow | null> {
  const scope = departmentScope(user);
  const { neon } = await import("@neondatabase/serverless");
  const run = neon(process.env.DATABASE_URL!);

  const rows = await run(
    `SELECT d.id, d.reference, d.title, d.description, d.document_type, d.product,
            d.department_id, dep.name AS department_name, d.filing_year,
            d.folder_id, fol.name AS folder_name,
            d.filing_date::text AS filing_date, d.period_start::text AS period_start,
            d.period_end::text AS period_end, d.counterparty, d.status,
            d.confidentiality, d.access_level, d.tags, d.file_name, d.mime_type,
            d.size_bytes, d.sha256, d.version, d.download_count, u.name AS uploader_name,
            d.uploaded_by, d.deleted_at, d.deleted_by, d.purge_after, d.purged_at,
            d.created_at, d.updated_at
     FROM documents d
     JOIN departments dep ON dep.id = d.department_id
     LEFT JOIN folders fol ON fol.id = d.folder_id
     LEFT JOIN users u ON u.id = d.uploaded_by
     WHERE d.id = $1
       AND d.deleted_at IS NULL AND d.purged_at IS NULL
       AND (${scopeFragment(scope, "d.department_id")})
     LIMIT 1`,
    [id],
  );

  return (rows[0] as unknown as DocumentRow) ?? null;
}

/** Distinct filing years present, scoped to the caller's visibility. */
export async function availableYears(user: SessionUser): Promise<number[]> {
  const scope = departmentScope(user);
  const { neon } = await import("@neondatabase/serverless");
  const run = neon(process.env.DATABASE_URL!);

  const rows = await run(
    `SELECT DISTINCT filing_year FROM documents
     WHERE ${scopeFragment(scope)}
       AND deleted_at IS NULL AND purged_at IS NULL
     ORDER BY filing_year DESC`,
  );
  return rows.map((r) => Number(r.filing_year));
}

/** Dashboard metrics, scoped. */
export async function dashboardStats(user: SessionUser, year?: number | null) {
  const scope = departmentScope(user);
  const { neon } = await import("@neondatabase/serverless");
  const run = neon(process.env.DATABASE_URL!);
  const scopeSql = scopeFragment(scope);
  const safeYear = Number(year);
  const yearSql = Number.isInteger(safeYear) && safeYear > 0 ? `AND filing_year = ${safeYear}` : "";
  // Live records only: the Recycle Bin and the permanent Archive are counted
  // on their own pages, never on the dashboard.
  const liveSql = "AND deleted_at IS NULL AND purged_at IS NULL";

  const [totals, byType, byDept, recent, years] = await Promise.all([
    run(
      `SELECT count(*)::int AS total,
              coalesce(sum(size_bytes),0)::bigint AS bytes,
              count(DISTINCT department_id)::int AS departments,
              count(*) FILTER ( WHERE status = 'ACTIVE' )::int AS active,
              count(*) FILTER ( WHERE status = 'ARCHIVED' )::int AS archived
       FROM documents WHERE ${scopeSql} ${yearSql} ${liveSql}`,
    ),
    run(
      `SELECT document_type AS key, count(*)::int AS count
       FROM documents WHERE ${scopeSql} ${yearSql} ${liveSql}
       GROUP BY document_type ORDER BY count DESC LIMIT 8`,
    ),
    run(
      `SELECT dep.name AS key, count(*)::int AS count
       FROM documents d JOIN departments dep ON dep.id = d.department_id
       WHERE ${scopeSql} ${yearSql} ${liveSql}
       GROUP BY dep.name ORDER BY count DESC LIMIT 8`,
    ),
    run(
      `SELECT d.id, d.reference, d.title, d.filing_year, d.created_at,
              dep.name AS department_name, d.document_type, d.product
       FROM documents d JOIN departments dep ON dep.id = d.department_id
       WHERE ${scopeSql} ${yearSql} ${liveSql}
       ORDER BY d.created_at DESC LIMIT 6`,
    ),
    run(`SELECT DISTINCT filing_year FROM documents WHERE ${scopeSql} ${liveSql} ORDER BY filing_year DESC`),
  ]);

  return {
    total: totals[0]?.total ?? 0,
    bytes: Number(totals[0]?.bytes ?? 0),
    departments: totals[0]?.departments ?? 0,
    active: totals[0]?.active ?? 0,
    archived: totals[0]?.archived ?? 0,
    byType: (byType ?? []) as Array<{ key: string; count: number }>,
    byDepartment: (byDept ?? []) as Array<{ key: string; count: number }>,
    recent: (recent ?? []) as Array<Record<string, unknown>>,
    years: years.map((y) => Number(y.filing_year)),
  };
}

// ---------------------------------------------------------------------------
// Recycle Bin (30-day grace) and the permanent Archive (Super Admin only)
// ---------------------------------------------------------------------------

export interface BinRow extends DocumentRow {
  days_left: number;
  deleted_by_name: string | null;
}

/**
 * Records sitting in the Recycle Bin — deleted but not yet moved to the
 * Archive. Scoped exactly like every other document query.
 */
export async function listRecycleBin(user: SessionUser): Promise<BinRow[]> {
  const scope = departmentScope(user);
  const { neon } = await import("@neondatabase/serverless");
  const run = neon(process.env.DATABASE_URL!);

  const rows = await run(
    `SELECT d.id, d.reference, d.title, d.description, d.document_type, d.product,
            d.department_id, dep.name AS department_name, d.filing_year,
            d.folder_id, fol.name AS folder_name,
            d.filing_date::text AS filing_date, d.period_start::text AS period_start,
            d.period_end::text AS period_end, d.counterparty, d.status,
            d.confidentiality, d.access_level, d.tags, d.file_name, d.mime_type,
            d.size_bytes, d.sha256, d.version, d.download_count,
            u.name AS uploader_name, d.uploaded_by,
            d.deleted_at, d.deleted_by, d.purge_after, d.purged_at,
            du.name AS deleted_by_name,
            greatest(0, ceil(extract(epoch FROM (d.purge_after - now())) / 86400))::int AS days_left,
            d.created_at, d.updated_at
     FROM documents d
     JOIN departments dep ON dep.id = d.department_id
     LEFT JOIN folders fol ON fol.id = d.folder_id
     LEFT JOIN users u ON u.id = d.uploaded_by
     LEFT JOIN users du ON du.id = d.deleted_by
     WHERE d.deleted_at IS NOT NULL AND d.purged_at IS NULL
       AND (${scopeFragment(scope, "d.department_id")})
     ORDER BY d.deleted_at DESC`,
  );
  return rows as unknown as BinRow[];
}

/** The permanent Archive — Super Admin only, restorable, never deletable. */
export async function listArchive(): Promise<DocumentRow[]> {
  const { neon } = await import("@neondatabase/serverless");
  const run = neon(process.env.DATABASE_URL!);

  const rows = await run(
    `SELECT d.id, d.reference, d.title, d.description, d.document_type, d.product,
            d.department_id, dep.name AS department_name, d.filing_year,
            d.folder_id, fol.name AS folder_name,
            d.filing_date::text AS filing_date, d.period_start::text AS period_start,
            d.period_end::text AS period_end, d.counterparty, d.status,
            d.confidentiality, d.access_level, d.tags, d.file_name, d.mime_type,
            d.size_bytes, d.sha256, d.version, d.download_count,
            u.name AS uploader_name, d.uploaded_by,
            d.deleted_at, d.deleted_by, d.purge_after, d.purged_at,
            d.created_at, d.updated_at
     FROM documents d
     JOIN departments dep ON dep.id = d.department_id
     LEFT JOIN folders fol ON fol.id = d.folder_id
     LEFT JOIN users u ON u.id = d.uploaded_by
     WHERE d.purged_at IS NOT NULL
     ORDER BY d.purged_at DESC`,
  );
  return rows as unknown as DocumentRow[];
}

/**
 * Move every Recycle Bin record whose grace period has expired into the
 * permanent Archive. Called opportunistically when the bin is opened and by
 * the Vercel cron endpoint.
 */
export async function purgeDueDocuments(): Promise<number> {
  const { neon } = await import("@neondatabase/serverless");
  const run = neon(process.env.DATABASE_URL!);
  const rows = await run(
    `UPDATE documents
        SET purged_at = now()
      WHERE deleted_at IS NOT NULL
        AND purged_at IS NULL
        AND purge_after IS NOT NULL
        AND purge_after <= now()
      RETURNING id`,
  );
  return rows.length;
}
