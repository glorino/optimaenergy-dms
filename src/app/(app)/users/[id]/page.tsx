import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { requireCapability, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { ROLE_LABELS, isAdminRole, type Role } from "@/lib/brand";
import {
  PageHeader, Card, Badge, formatDateTime, Alert,
} from "@/components/ui";
import UserAvatar from "@/components/user-avatar";
import UserActions from "./user-actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "User" };

const ROLE_TONE: Record<string, string> = {
  SUPER_ADMIN: "brand", MANAGER: "info", DEPARTMENT_ADMIN: "warning", STAFF: "neutral",
};

export default async function UserDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireSession();
  const { id } = await params;

  try {
    requireCapability(actor, "user:read:any");
  } catch (err) {
    if (err instanceof AuthError) redirect("/dashboard");
    throw err;
  }

  const rows = (await sql`
    SELECT u.id, u.email, u.name, u.role, u.is_active, u.job_title, u.phone,
           u.last_login_at, u.last_login_ip, u.created_at, u.must_change_password,
           u.failed_attempts, u.locked_until, u.password_changed_at,
           u.avatar IS NOT NULL AS has_avatar,
           d.name AS department_name, d.id AS department_id,
           c.name AS creator_name
    FROM users u
    LEFT JOIN departments d ON d.id = u.department_id
    LEFT JOIN users c ON c.id = u.created_by
    WHERE u.id = ${id}
    LIMIT 1
  `) as unknown as Array<Record<string, unknown>>;

  if (!rows.length) notFound();
  const u = rows[0];

  const isGlobal = isAdminRole(actor.role);
  const inScope = isGlobal || u.department_id === actor.departmentId || actor.id === u.id;
  if (!inScope) redirect("/users");

  const [activity, docCount] = await Promise.all([
    sql`
      SELECT action, summary, created_at, ip_address
      FROM audit_logs
      WHERE actor_id = ${id}
      ORDER BY created_at DESC
      LIMIT 10
    `,
    sql`SELECT count(*)::int AS c FROM documents WHERE uploaded_by = ${id}`,
  ]);

  const role = u.role as Role;
  const canManage = isGlobal || (actor.role === "DEPARTMENT_ADMIN" && u.department_id === actor.departmentId && role === "STAFF");
  const canReset = canManage && role !== "SUPER_ADMIN";

  return (
    <>
      <div className="mb-5">
        <Link
          href="/users"
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-500 hover:text-black"
        >
          ← Back to users
        </Link>
      </div>

      <PageHeader
        title={String(u.name)}
        subtitle={String(u.email)}
        actions={
          canManage ? (
            <UserActions
              userId={String(u.id)}
              currentRole={role}
              actorRole={actor.role}
              isActive={Boolean(u.is_active)}
              departmentId={(u.department_id as string) ?? null}
              isSelf={actor.id === u.id}
            />
          ) : undefined
        }
      />

      {u.locked_until && new Date(String(u.locked_until)) > new Date() && (
        <div className="mb-6">
          <Alert tone="danger" title="Account temporarily locked">
            Too many failed sign-ins. Unlocks automatically at{" "}
            {formatDateTime(String(u.locked_until))}.
          </Alert>
        </div>
      )}

      {Boolean(u.must_change_password) && (
        <div className="mb-6">
          <Alert tone="warning" title="Temporary password in use">
            This account still has its initial password. The user must change it at
            next sign-in.
          </Alert>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card>
            <div className="flex items-start gap-5">
              <UserAvatar userId={String(u.id)} name={String(u.name)} size={64} known={Boolean(u.has_avatar)} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-extrabold text-black">{String(u.name)}</h2>
                  <Badge tone={ROLE_TONE[role]}>{ROLE_LABELS[role]}</Badge>
                  {u.is_active ? (
                    <Badge tone="success">Active</Badge>
                  ) : (
                    <Badge tone="danger">Disabled</Badge>
                  )}
                </div>
                <p className="mt-1 text-sm text-ink-500">{String(u.email)}</p>
                <p className="mt-0.5 text-[13px] text-ink-400">
                  {String(u.job_title || "No job title")} ·{" "}
                  {String(u.department_name ?? "All departments")}
                </p>
              </div>
            </div>

            <dl className="mt-6 grid gap-x-6 gap-y-3.5 sm:grid-cols-2">
              <Item label="Role" value={ROLE_LABELS[role]} />
              <Item label="Department" value={String(u.department_name ?? "— all departments")} />
              <Item label="Phone" value={String(u.phone || "—")} />
              <Item label="Created by" value={String(u.creator_name ?? "System / seed")} />
              <Item label="Account created" value={formatDateTime(String(u.created_at))} />
              <Item label="Last sign-in" value={u.last_login_at ? formatDateTime(String(u.last_login_at)) : "Never"} />
              <Item label="Last IP" value={String(u.last_login_ip ?? "—")} />
              <Item label="Password last changed" value={formatDateTime(String(u.password_changed_at))} />
              <Item label="Documents filed" value={String((docCount[0] as { c: number }).c)} />
              <Item label="Failed attempts (total)" value={String(u.failed_attempts ?? 0)} />
            </dl>
          </Card>

          <Card>
            <h2 className="mb-5 text-base font-bold text-black">Recent activity</h2>
            {(activity as unknown as Array<Record<string, unknown>>).length ? (
              <ol className="space-y-3.5">
                {(activity as unknown as Array<Record<string, unknown>>).map((a, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] leading-snug text-ink-700">
                        {String(a.summary ?? a.action)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-400">
                        {formatDateTime(String(a.created_at))}
                        {a.ip_address ? ` · ${String(a.ip_address)}` : ""}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[13px] text-ink-400">No activity recorded yet.</p>
            )}
          </Card>
        </div>

        <aside className="space-y-6">
          <Card className="bg-black text-white">
            <h3 className="text-[13px] font-bold uppercase tracking-wider text-brand">
              What this role can do
            </h3>
            <p className="mt-3 text-[13px] leading-relaxed text-ink-300">
              {role === "SUPER_ADMIN"
                ? "Full control: all departments, all users, system settings and the audit log."
                : role === "MANAGER"
                  ? "Sees every department, creates departments and provisions user accounts."
                  : role === "DEPARTMENT_ADMIN"
                    ? "Manages users and documents within their own department."
                    : "Files and views documents within their own department only."}
            </p>
            <div className="mt-4 border-t border-white/10 pt-4 text-[12px] text-ink-400">
              Department scoping is enforced in the data layer, not the interface.
            </div>
          </Card>

          {!canReset && (
            <Alert tone="info">
              You can only reset passwords for Staff accounts inside your own
              department.
            </Alert>
          )}
        </aside>
      </div>
    </>
  );
}

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="border-b border-ink-50 pb-3">
      <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-400">{label}</dt>
      <dd className="mt-1 break-words text-sm text-black">{value}</dd>
    </div>
  );
}
