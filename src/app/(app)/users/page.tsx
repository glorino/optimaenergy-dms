import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { requireCapability, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { ROLE_LABELS, isAdminRole, type Role } from "@/lib/brand";
import { PageHeader, Card, Badge, Empty, formatDateTime } from "@/components/ui";
import UserAvatar from "@/components/user-avatar";
import RotatingCaption from "@/components/rotating-caption";
import NewUserDialog from "@/components/new-user-dialog";

export const dynamic = "force-dynamic";
export const metadata = { title: "Users" };

const ROLE_TONE: Record<string, string> = {
  SUPER_ADMIN: "brand", MANAGER: "info", DEPARTMENT_ADMIN: "warning", STAFF: "neutral",
};

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireSession();
  try {
    requireCapability(user, "user:read:any");
  } catch (err) {
    if (err instanceof AuthError) redirect("/dashboard");
    throw err;
  }

  const sp = await searchParams;
  const str = (k: string): string | undefined => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const deptFilter = str("department") || null;
  const roleFilter = str("role") || null;
  const q = str("q") || "";

  const isGlobal = isAdminRole(user.role);

  const departments = (await sql`
    SELECT id, name FROM departments ORDER BY name
  `) as unknown as Array<{ id: string; name: string }>;

  const rows = (await sql`
    SELECT u.id, u.name, u.email, u.username, u.role, u.is_active, u.job_title,
           u.last_login_at, u.created_at, u.must_change_password,
           u.avatar IS NOT NULL AS has_avatar,
           d.name AS department_name, d.id AS department_id
    FROM users u
    LEFT JOIN departments d ON d.id = u.department_id
    WHERE (${isGlobal} OR u.department_id = ${user.departmentId})
      AND (${deptFilter ?? null}::text IS NULL OR u.department_id::text = ${deptFilter ?? null})
      AND (${roleFilter ?? null}::text IS NULL OR u.role = ${roleFilter ?? null})
      AND (
        ${q ?? null}::text IS NULL
        OR u.name ILIKE ${"%" + q + "%"}
        OR u.email ILIKE ${"%" + q + "%"}
      )
    ORDER BY
      CASE u.role
        WHEN 'SUPER_ADMIN' THEN 0 WHEN 'MANAGER' THEN 1
        WHEN 'DEPARTMENT_ADMIN' THEN 2 ELSE 3 END,
      u.name ASC
  `) as unknown as Array<{
    id: string; name: string; email: string; username: string | null; role: Role; is_active: boolean;
    job_title: string | null; last_login_at: string | null; created_at: string;
    must_change_password: boolean; department_name: string | null; department_id: string | null;
    has_avatar: boolean;
  }>;

  return (
    <>
      <PageHeader
        title="Users"
        subtitle={
          <RotatingCaption
            className="text-sm text-ink-500"
            captions={[
              isGlobal
                ? "Provision accounts and tie each user to a department."
                : `Accounts in ${user.departmentName}.`,
              "Every account carries its own unique username and password.",
              "Every AGO and PMS record — filed, secured and one search away.",
              "Department-scoped e-filing with a complete audit trail.",
              "File once. Find instantly — by year, type, product or reference.",
              "Your records, your department, your permissions.",
              "Secured by design — every view and download is logged.",
            ]}
          />
        }
        actions={<NewUserDialog departments={departments} currentUserRole={user.role} />}
      />

      {/* Quick role stats */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["SUPER_ADMIN", "MANAGER", "DEPARTMENT_ADMIN", "STAFF"] as Role[]).map((r) => {
          const count = rows.filter((u) => u.role === r).length;
          return (
            <div key={r} className="card px-4 py-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">
                {ROLE_LABELS[r]}
              </p>
              <p className="mt-1 text-xl font-extrabold text-black">{count}</p>
            </div>
          );
        })}
      </div>

      {rows.length ? (
        <Card padded={false} className="overflow-x-auto">
          <table className="hidden w-full text-left md:table">
            <thead>
              <tr className="border-b border-ink-100 bg-ink-50/70">
                <Th>User</Th>
                <Th>Department</Th>
                <Th>Role</Th>
                <Th>Status</Th>
                <Th>Last sign-in</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((u) => (
                <tr key={u.id} className="transition hover:bg-brand/[0.04]">
                  <td className="px-4 py-3.5">
                    <Link href={`/users/${u.id}`} className="flex items-center gap-3 group">
                      <UserAvatar userId={u.id} name={u.name} size={34} known={Boolean(u.has_avatar)} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-black group-hover:underline">
                          {u.name}
                          {u.id === user.id && (
                            <span className="ml-1.5 text-[11px] font-bold text-brand">(you)</span>
                          )}
                        </span>
                        <span className="block truncate text-xs text-ink-400">
                          {u.email}
                          {u.username && (
                            <span className="ml-1.5 font-mono font-semibold text-ink-500">
                              {"@" + u.username}
                            </span>
                          )}
                        </span>
                      </span>
                    </Link>
                  </td>
                  <td className="px-4 py-3.5 text-[13px] text-ink-600">
                    {u.department_name ?? <span className="text-ink-300">— all departments</span>}
                  </td>
                  <td className="px-4 py-3.5">
                    <Badge tone={ROLE_TONE[u.role]}>{ROLE_LABELS[u.role]}</Badge>
                  </td>
                  <td className="px-4 py-3.5">
                    {u.is_active ? (
                      <Badge tone="success">Active</Badge>
                    ) : (
                      <Badge tone="danger">Disabled</Badge>
                    )}
                    {u.must_change_password && u.is_active && (
                      <Badge tone="warning" className="ml-1.5">New pw</Badge>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-[13px] text-ink-500">
                    {u.last_login_at ? formatDateTime(u.last_login_at) : "Never"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="divide-y divide-ink-100 md:hidden">
            {rows.map((u) => (
              <Link key={u.id} href={`/users/${u.id}`} className="block p-4 hover:bg-ink-50">
                <div className="flex items-center gap-3">
                  <UserAvatar userId={u.id} name={u.name} size={36} known={Boolean(u.has_avatar)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-black">{u.name}</p>
                    <p className="truncate text-xs text-ink-400">
                      {u.email}
                      {u.username && <span className="font-mono">{" · @" + u.username}</span>}
                    </p>
                  </div>
                  <Badge tone={ROLE_TONE[u.role]}>{ROLE_LABELS[u.role]}</Badge>
                </div>
                <p className="mt-2 text-xs text-ink-400">
                  {u.department_name ?? "All departments"} ·{" "}
                  {u.is_active ? "Active" : "Disabled"}
                </p>
              </Link>
            ))}
          </div>
        </Card>
      ) : (
        <Empty
          icon="👥"
          title="No users found"
          description={
            q || deptFilter || roleFilter
              ? "Try clearing the filters above."
              : "Add your first team member to give them access."
          }
          action={<NewUserDialog departments={departments} currentUserRole={user.role} />}
        />
      )}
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
