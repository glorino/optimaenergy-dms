import "server-only";
import { sql } from "./db";
import type { SessionUser } from "./auth";

export type AuditAction =
  | "auth.login"
  | "auth.login_failed"
  | "auth.logout"
  | "auth.password_changed"
  | "auth.account_locked"
  | "user.created"
  | "user.updated"
  | "user.deactivated"
  | "user.reactivated"
  | "user.password_reset"
  | "user.avatar_updated"
  | "department.created"
  | "department.updated"
  | "department.deactivated"
  | "document.uploaded"
  | "document.viewed"
  | "document.updated"
  | "document.downloaded"
  | "document.deleted"
  | "document.restored"
  | "document.restored_from_archive"
  | "document.archived"
  | "document.version_added"
  | "document.signed"
  | "folder.created"
  | "folder.updated"
  | "folder.deleted"
  | "signature.saved"
  | "notification.sent"
  | "settings.updated";

interface AuditInput {
  action: AuditAction;
  entityType?: string;
  entityId?: string;
  summary?: string;
  metadata?: Record<string, unknown>;
  departmentId?: string | null;
}

function clientMeta(): { ip: string | null; ua: string | null } {
  // Best-effort; Next.js route handlers expose these via headers() in callers.
  return { ip: null, ua: null };
}

/**
 * Append an audit record. Never throws — auditing must not break the
 * business operation it is recording.
 */
export async function audit(
  actor: SessionUser | null,
  input: AuditInput,
  meta: { ip?: string; userAgent?: string } = {},
): Promise<void> {
  try {
    const { ip, ua } = clientMeta();
    await sql`
      INSERT INTO audit_logs
        (actor_id, actor_name, actor_role, department_id, action,
         entity_type, entity_id, summary, metadata, ip_address, user_agent)
      VALUES (
        ${actor?.id ?? null},
        ${actor?.name ?? "system"},
        ${actor?.role ?? "SYSTEM"},
        ${input.departmentId ?? actor?.departmentId ?? null},
        ${input.action},
        ${input.entityType ?? null},
        ${input.entityId ?? null},
        ${input.summary ?? null},
        ${JSON.stringify(input.metadata ?? {})}::jsonb,
        ${meta.ip ?? ip},
        ${meta.userAgent ?? ua}
      )
    `;
  } catch (err) {
    console.error("[audit] failed to write log:", err);
  }
}

export interface AuditRow {
  id: number;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string | null;
  department_id: string | null;
  department_name: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  summary: string | null;
  metadata: Record<string, unknown>;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
}

export async function listAudit(user: SessionUser, opts: {
  page?: number;
  pageSize?: number;
  action?: string;
  departmentId?: string;
  from?: string;
  to?: string;
  q?: string;
} = {}): Promise<{ rows: AuditRow[]; total: number }> {
  const page = Math.max(1, opts.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const rows = await sql`
    SELECT a.id, a.actor_id, a.actor_name, a.actor_role, a.department_id,
           d.name AS department_name, a.action, a.entity_type, a.entity_id,
           a.summary, a.metadata, a.ip_address, a.user_agent, a.created_at
    FROM audit_logs a
    LEFT JOIN departments d ON d.id = a.department_id
    WHERE (${user.role} IN ('SUPER_ADMIN','MANAGER') OR a.department_id = ${user.departmentId})
      AND (${opts.action ?? null}::text IS NULL OR a.action = ${opts.action ?? null})
      AND (${opts.departmentId ?? null}::text IS NULL OR a.department_id::text = ${opts.departmentId ?? null})
      AND (${opts.from ?? null}::text IS NULL OR a.created_at >= ${opts.from ?? null}::timestamptz)
      AND (${opts.to ?? null}::text IS NULL OR a.created_at < (${opts.to ?? null}::date + interval '1 day'))
      AND (
        ${opts.q ?? null}::text IS NULL
        OR a.summary ILIKE ${"%" + (opts.q ?? "") + "%"}
        OR a.actor_name ILIKE ${"%" + (opts.q ?? "") + "%"}
        OR a.action ILIKE ${"%" + (opts.q ?? "") + "%"}
      )
    ORDER BY a.created_at DESC
    LIMIT ${pageSize} OFFSET ${offset}
  `;

  const countRows = await sql`
    SELECT count(*)::int AS total
    FROM audit_logs a
    WHERE (${user.role} IN ('SUPER_ADMIN','MANAGER') OR a.department_id = ${user.departmentId})
      AND (${opts.action ?? null}::text IS NULL OR a.action = ${opts.action ?? null})
      AND (${opts.departmentId ?? null}::text IS NULL OR a.department_id::text = ${opts.departmentId ?? null})
      AND (${opts.from ?? null}::text IS NULL OR a.created_at >= ${opts.from ?? null}::timestamptz)
      AND (${opts.to ?? null}::text IS NULL OR a.created_at < (${opts.to ?? null}::date + interval '1 day'))
      AND (
        ${opts.q ?? null}::text IS NULL
        OR a.summary ILIKE ${"%" + (opts.q ?? "") + "%"}
        OR a.actor_name ILIKE ${"%" + (opts.q ?? "") + "%"}
        OR a.action ILIKE ${"%" + (opts.q ?? "") + "%"}
      )
  `;

  return { rows: rows as unknown as AuditRow[], total: (countRows[0]?.total as number) ?? 0 };
}
