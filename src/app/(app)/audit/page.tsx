import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { requireCapability, AuthError } from "@/lib/rbac";
import { listAudit } from "@/lib/audit";
import { sql } from "@/lib/db";
import { isGlobalRole } from "@/lib/brand";
import { PageHeader, Card, Badge, Empty, formatDateTime } from "@/components/ui";
import RotatingCaption from "@/components/rotating-caption";
import Pagination from "@/components/pagination";
import AuditFilters from "@/components/audit-filters";

export const dynamic = "force-dynamic";
export const metadata = { title: "Audit log" };

const ACTION_TONE: Record<string, string> = {
  "auth.login": "success",
  "auth.login_failed": "danger",
  "auth.account_locked": "danger",
  "auth.password_changed": "warning",
  "user.password_reset": "warning",
  "user.deactivated": "danger",
  "document.deleted": "danger",
  "document.uploaded": "brand",
  "document.signed": "success",
  "document.version_added": "info",
  "user.avatar_updated": "neutral",
  "folder.created": "info",
  "department.created": "info",
};

const ACTION_LABELS: Record<string, string> = {
  "auth.login": "Signed in",
  "auth.login_failed": "Failed sign-in",
  "auth.logout": "Signed out",
  "auth.password_changed": "Password changed",
  "auth.account_locked": "Account locked",
  "user.created": "User created",
  "user.updated": "User updated",
  "user.deactivated": "User deactivated",
  "user.reactivated": "User reactivated",
  "user.password_reset": "Password reset",
  "user.avatar_updated": "Profile photo updated",
  "department.created": "Department created",
  "department.updated": "Department updated",
  "department.deactivated": "Department deactivated",
  "document.uploaded": "Document filed",
  "document.viewed": "Document viewed",
  "document.updated": "Document updated",
  "document.downloaded": "Document downloaded",
  "document.deleted": "Document deleted",
  "document.archived": "Document archived",
  "document.signed": "Document signed",
  "document.version_added": "New version filed",
  "folder.created": "Folder created",
  "folder.updated": "Folder renamed/moved",
  "folder.deleted": "Folder deleted",
  "signature.saved": "Signature saved",
  "settings.updated": "Settings updated",
};

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireSession();
  try {
    requireCapability(user, "audit:read");
  } catch (err) {
    if (err instanceof AuthError) redirect("/dashboard");
    throw err;
  }

  const sp = await searchParams;
  const str = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };

  const page = str("page") ? Math.max(1, Number(str("page"))) : 1;

  const deptPromise: Promise<Array<{ id: string; name: string }>> = isGlobalRole(
    user.role,
  )
    ? (sql`SELECT id, name FROM departments WHERE is_active ORDER BY name`.then(
        (r) => r as unknown as Array<{ id: string; name: string }>,
      ) as unknown as Promise<Array<{ id: string; name: string }>>)
    : Promise.resolve([]);

  const [result, departments, actions] = await Promise.all([
    listAudit(user, {
      page,
      pageSize: 25,
      action: str("action") || undefined,
      departmentId: str("department") || undefined,
      from: str("from") || undefined,
      to: str("to") || undefined,
      q: str("q") || undefined,
    }),
    deptPromise,
    sql`
      SELECT action, count(*)::int AS count
      FROM audit_logs
      GROUP BY action ORDER BY count DESC LIMIT 30
    `.then((r) => r as unknown as Array<{ action: string; count: number }>),
  ]);

  const activeFilters = ["action", "department", "from", "to", "q"].filter(
    (k) => str(k),
  ).length;

  return (
    <>
      <PageHeader
        title="Audit log"
        subtitle={
          <RotatingCaption
            className="text-sm text-ink-500"
            captions={[
              "Every sensitive action, append-only and tamper-resistant. Retained indefinitely.",
              "Every AGO and PMS record — filed, secured and one search away.",
              "From the archive binder to the cloud — nothing gets lost.",
              "Department-scoped e-filing with a complete audit trail.",
              "File once. Find instantly — by year, type, product or reference.",
              "Your records, your department, your permissions.",
              "Secured by design — every view and download is logged.",
            ]}
          />
        }
        actions={
          <span className="badge bg-brand/15 text-brand-700 ring-brand/40">
            {result.total.toLocaleString()} events
          </span>
        }
      />

      <AuditFilters
        departments={departments.map((d) => ({ value: d.id, label: d.name }))}
        actions={(actions as Array<{ action: string; count: number }>).map((a) => ({
          value: a.action,
          label: `${ACTION_LABELS[a.action] ?? a.action} (${a.count})`,
        }))}
        activeCount={activeFilters}
      />

      <div className="mt-5">
        {result.rows.length ? (
          <Card padded={false} className="overflow-x-auto">
            <table className="hidden w-full text-left lg:table">
              <thead>
                <tr className="border-b border-ink-100 bg-ink-50/70">
                  <Th>When</Th>
                  <Th>Actor</Th>
                  <Th>Action</Th>
                  <Th>Detail</Th>
                  <Th>Department</Th>
                  <Th>IP</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {result.rows.map((a) => (
                  <tr key={a.id} className="transition hover:bg-ink-50/60">
                    <td className="whitespace-nowrap px-4 py-3 text-[12.5px] text-ink-500">
                      {formatDateTime(a.created_at)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-[13px] font-semibold text-black">
                        {a.actor_name ?? "System"}
                      </p>
                      <p className="text-[11px] text-ink-400">
                        {a.actor_role?.replace(/_/g, " ") ?? ""}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={ACTION_TONE[a.action] ?? "neutral"}>
                        {ACTION_LABELS[a.action] ?? a.action.replace(/_/g, " ")}
                      </Badge>
                    </td>
                    <td className="max-w-[340px] px-4 py-3">
                      <p className="line-clamp-2 text-[13px] text-ink-600">
                        {a.summary ?? "—"}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-[12.5px] text-ink-500">
                      {a.department_name ?? "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[11.5px] text-ink-400">
                      {a.ip_address ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Mobile */}
            <ol className="divide-y divide-ink-100 lg:hidden">
              {result.rows.map((a) => (
                <li key={a.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <Badge tone={ACTION_TONE[a.action] ?? "neutral"}>
                      {ACTION_LABELS[a.action] ?? a.action.replace(/_/g, " ")}
                    </Badge>
                    <span className="shrink-0 text-[11px] text-ink-400">
                      {formatDateTime(a.created_at)}
                    </span>
                  </div>
                  <p className="mt-2 text-[13px] font-semibold text-black">
                    {a.actor_name ?? "System"}
                  </p>
                  <p className="mt-1 text-[13px] leading-snug text-ink-600">
                    {a.summary ?? "—"}
                  </p>
                  <p className="mt-1.5 text-[11px] text-ink-400">
                    {a.department_name ?? "—"}
                    {a.ip_address ? ` · ${a.ip_address}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        ) : (
          <Empty
            icon="🛡"
            title="No audit events match"
            description={
              activeFilters
                ? "Try clearing the filters — the log may simply be empty for this selection."
                : "Activity will appear here as people sign in and file documents."
            }
          />
        )}
      </div>

      <Pagination page={page} pageCount={Math.max(1, Math.ceil(result.total / 25))} total={result.total} />
    </>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-ink-400">
      {children}
    </th>
  );
}
