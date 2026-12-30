import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { requireCapability, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { isAdminRole } from "@/lib/brand";
import { PageHeader, Card, Badge, Empty, formatDate } from "@/components/ui";
import RotatingCaption from "@/components/rotating-caption";
import NewDepartmentDialog from "@/components/new-department-dialog";

export const dynamic = "force-dynamic";
export const metadata = { title: "Departments" };

export default async function DepartmentsPage() {
  const user = await requireSession();
  try {
    requireCapability(user, "department:read:any");
  } catch (err) {
    if (err instanceof AuthError) redirect("/dashboard");
    throw err;
  }

  const rows = (await sql`
    SELECT d.id, d.name, d.code, d.description, d.is_active, d.created_at,
           (SELECT count(*)::int FROM users u WHERE u.department_id = d.id AND u.is_active) AS member_count,
           (SELECT count(*)::int FROM documents doc WHERE doc.department_id = d.id) AS doc_count
    FROM departments d
    ORDER BY d.is_active DESC, d.name ASC
  `) as unknown as Array<{
    id: string; name: string; code: string; description: string | null;
    is_active: boolean; created_at: string; member_count: number; doc_count: number;
  }>;

  return (
    <>
      <PageHeader
        title="Departments"
        subtitle={
          <RotatingCaption
            className="text-sm text-ink-500"
            captions={[
              "Each department is a separate e-filing cabinet. Users only see the cabinet they belong to.",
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
          isAdminRole(user.role) ? <NewDepartmentDialog /> : undefined
        }
      />

      {rows.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((d) => (
            <div
              key={d.id}
              className={`card flex flex-col p-5 transition hover:-translate-y-0.5 hover:shadow-pop ${
                d.is_active ? "" : "opacity-60"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-black text-[13px] font-extrabold text-brand">
                    {d.code.slice(0, 3)}
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate text-[15px] font-bold text-black">{d.name}</h2>
                    <p className="mt-0.5 font-mono text-[11px] font-semibold text-ink-400">
                      {d.code}
                    </p>
                  </div>
                </div>
                <Badge tone={d.is_active ? "success" : "muted"}>
                  {d.is_active ? "Active" : "Inactive"}
                </Badge>
              </div>

              {d.description && (
                <p className="mt-3 line-clamp-2 text-[13px] leading-relaxed text-ink-500">
                  {d.description}
                </p>
              )}

              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-ink-100 pt-4">
                <div>
                  <p className="text-[20px] font-extrabold leading-none text-black">
                    {d.member_count}
                  </p>
                  <p className="mt-1 text-[11px] uppercase tracking-wider text-ink-400">
                    Members
                  </p>
                </div>
                <div>
                  <p className="text-[20px] font-extrabold leading-none text-black">
                    {d.doc_count}
                  </p>
                  <p className="mt-1 text-[11px] uppercase tracking-wider text-ink-400">
                    Documents
                  </p>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-2">
                <Link
                  href={`/documents?department=${d.id}`}
                  className="btn-ghost btn-sm flex-1"
                >
                  View files
                </Link>
                <Link
                  href={`/users?department=${d.id}`}
                  className="btn-ghost btn-sm flex-1"
                >
                  Members
                </Link>
              </div>

              <p className="mt-3 text-[11px] text-ink-300">
                Created {formatDate(d.created_at)}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <Empty
          icon="🏢"
          title="No departments yet"
          description="Create your first department to start e-filing — e.g. Operations, Finance, Trading."
          action={<NewDepartmentDialog />}
        />
      )}

      <Card className="mt-6 bg-black text-white">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-[15px] font-bold">How department scoping works</h3>
            <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-ink-300">
              Staff and Department Admins only ever query their own department.
              Managers and Super Admins bypass that restriction and see every
              department — this is enforced in the data layer, not just the UI.
            </p>
          </div>
          <span className="badge shrink-0 bg-brand/15 text-brand ring-brand/40">
            RBAC enforced server-side
          </span>
        </div>
      </Card>
    </>
  );
}
