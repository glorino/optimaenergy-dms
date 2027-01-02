import Link from "next/link";
import type { ReactNode } from "react";
import { requireSession } from "@/lib/auth";
import { dashboardStats } from "@/lib/documents";
import { sql } from "@/lib/db";
import { isGlobalRole, isAdminRole, filingYears, productLabel } from "@/lib/brand";
import {
  PageHeader, Stat, Card, Empty, ProductBadge, formatBytes, timeAgo,
} from "@/components/ui";
import { FadeIn, RiseCard, Stagger, StaggerItem } from "@/components/motion";
import BarList from "@/components/bar-list";
import RotatingCaption from "@/components/rotating-caption";
import YearFilter from "@/components/year-filter";

export const dynamic = "force-dynamic";

const TYPE_LABELS: Record<string, string> = {
  WAYBILL: "Waybill", STOCK_REPORT: "Stock Report", SUPPLIER_LEASE: "Supplier Lease",
  INVOICE: "Invoice", RECEIPT: "Receipt", PURCHASE_ORDER: "Purchase Order",
  DELIVERY_NOTE: "Delivery Note", AGREEMENT: "Agreement", CORRESPONDENCE: "Correspondence",
  REGULATORY: "Regulatory", FINANCIAL: "Financial", HUMAN_RESOURCE: "Human Resource",
  OTHER: "Other",
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const user = await requireSession();
  const params = await searchParams;
  const year = params.year ? Number(params.year) : null;

  const [stats, deptCount, userCount] = await Promise.all([
    dashboardStats(user, year),
    // Global roles see every active department; everyone else sees only theirs.
    isGlobalRole(user.role)
      ? sql`SELECT count(*)::int AS c FROM departments WHERE is_active`
      : user.departmentId
        ? sql`SELECT count(*)::int AS c FROM departments WHERE is_active AND id = ${user.departmentId}`
        : Promise.resolve([{ c: 0 }]),
    isAdminRole(user.role)
      ? sql`SELECT count(*)::int AS c FROM users WHERE is_active`
      : Promise.resolve([{ c: 0 }]),
  ]);

  const years = await filingYears();
  const knownYears = new Set(stats.years);
  const options = years.filter((y) => knownYears.has(y) || y === new Date().getFullYear());

  const global = isGlobalRole(user.role);
  // "Admin" everywhere on this page means Department Admin and above — normal
  // (staff) dashboards drop the department count card and the By department
  // panel, which carry no information outside an admin's wider view.
  const admin = isAdminRole(user.role);

  const typeTotal = stats.byType.reduce((sum, r) => sum + r.count, 0);
  const deptTotal = stats.byDepartment.reduce((sum, r) => sum + r.count, 0);

  return (
    <>
      <PageHeader
        title={`Welcome back, ${user.name.split(" ")[0]}`}
        subtitle={
          global ? (
            <RotatingCaption className="text-sm text-ink-500" />
          ) : (
            `Overview of ${user.departmentName ?? "your department"}.`
          )
        }
        actions={
          <>
            <YearFilter options={options} current={year} />
            <Link href="/documents/new" className="btn-primary px-4 py-2.5">
              ＋ File document
            </Link>
          </>
        }
      />

      {/* -------------------------------------------------------- Stats */}
      <Stagger
        className={`grid grid-cols-2 gap-4 ${admin ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}
        gap={0.08}
      >
        <StaggerItem>
          <Stat
            tone="brand"
            icon="🗂"
            label="Documents filed"
            value={stats.total.toLocaleString()}
            hint={year ? `Filing year ${year}` : "All years"}
          />
        </StaggerItem>
        {admin && (
          <StaggerItem>
            <Stat
              tone="sky"
              icon="🏢"
              label="Departments"
              value={deptCount[0]?.c ?? 0}
              hint={global ? "Active" : "Visible to you"}
            />
          </StaggerItem>
        )}
        <StaggerItem>
          <Stat
            tone="emerald"
            icon="💾"
            label="Storage used"
            value={formatBytes(stats.bytes)}
            hint={`${stats.active} active · ${stats.archived} archived`}
          />
        </StaggerItem>
        <StaggerItem>
          <Stat
            tone="violet"
            icon={admin ? "👥" : "🪪"}
            label={admin ? "Active users" : "Your department"}
            value={admin ? (userCount[0]?.c ?? 0) : (user.departmentName ?? "—")}
            hint={admin ? "Enabled accounts" : undefined}
          />
        </StaggerItem>
      </Stagger>

      {/* ------------------------------------------------------- Charts */}
      <div className={`mt-6 grid gap-6 ${admin ? "lg:grid-cols-2" : ""}`}>
        <RiseCard className="card p-5 sm:p-6">
          <PanelHead
            icon="🗂"
            iconClass="from-brand to-brand-400 shadow-brand"
            title="By document type"
            caption={`${typeTotal} ${typeTotal === 1 ? "record" : "records"} · ${stats.byType.length} ${
              stats.byType.length === 1 ? "type" : "types"
            } in play`}
            action={
              <Link href="/documents" className="text-[13px] font-semibold text-brand-600 hover:underline">
                View all →
              </Link>
            }
          />
          {stats.byType.length ? (
            <BarList
              rows={stats.byType.map((r) => ({ key: TYPE_LABELS[r.key] ?? r.key, count: r.count }))}
            />
          ) : (
            <p className="py-6 text-center text-sm text-ink-400">No documents yet.</p>
          )}
        </RiseCard>

        {admin && (
          <RiseCard delay={0.08} className="card p-5 sm:p-6">
            <PanelHead
              icon="🏢"
              iconClass="from-sky-500 to-cyan-400 shadow-[0_8px_24px_rgba(14,165,233,0.35)]"
              title="By department"
              caption={`${deptTotal} ${deptTotal === 1 ? "record" : "records"} · ${
                stats.byDepartment.length
              } ${stats.byDepartment.length === 1 ? "department" : "departments"} filing`}
              action={
                <Link href="/departments" className="text-[13px] font-semibold text-brand-600 hover:underline">
                  Manage →
                </Link>
              }
            />
            {stats.byDepartment.length ? (
              <BarList rows={stats.byDepartment} />
            ) : (
              <p className="py-6 text-center text-sm text-ink-400">No documents yet.</p>
            )}
          </RiseCard>
        )}
      </div>

      {/* ------------------------------------------------------- Recent */}
      <FadeIn className="mt-6">
        <Card padded={false} className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-100 bg-gradient-to-r from-brand/[0.09] via-transparent to-sky-500/[0.07] px-5 py-4 sm:px-6">
            <h2 className="text-base font-bold text-black">Recently filed</h2>
            <Link href="/documents" className="text-[13px] font-semibold text-brand-600 hover:underline">
              All documents →
            </Link>
          </div>

          {stats.recent.length ? (
            <div className="divide-y divide-ink-100">
              {stats.recent.map((d) => (
                <Link
                  key={String(d.id)}
                  href={`/documents/${d.id}`}
                  className="flex items-center gap-4 px-5 py-3.5 transition hover:bg-brand/[0.05] sm:px-6"
                >
                  <span
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-sm ${
                      d.product === "AGO"
                        ? "bg-amber-100 text-amber-700"
                        : d.product === "PMS"
                          ? "bg-sky-100 text-sky-700"
                          : "bg-ink-100 text-ink-500"
                    }`}
                    title={productLabel(String(d.product))}
                  >
                    {d.product === "AGO" ? "🛢" : d.product === "PMS" ? "⛽" : "📄"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-black">
                      {String(d.title)}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-ink-400">
                      {String(d.reference)} · {String(d.department_name)} ·{" "}
                      {TYPE_LABELS[String(d.document_type)] ?? String(d.document_type)}
                    </span>
                  </span>
                  <span className="hidden shrink-0 text-right sm:block">
                    <ProductBadge product={String(d.product)} />
                    <span className="mt-1 block text-[11px] text-ink-400">
                      {timeAgo(String(d.created_at))}
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="px-5 py-8 sm:px-6">
              <Empty
                icon="🗂"
                title="No documents filed yet"
                description={
                  user.role === "STAFF"
                    ? "Documents filed in your department will appear here."
                    : "Start by filing your first AGO or PMS record — waybills, stock reports and leases."
                }
                action={
                  <Link href="/documents/new" className="btn-primary px-4 py-2.5">
                    ＋ File your first document
                  </Link>
                }
              />
            </div>
          )}
        </Card>
      </FadeIn>

      {/* --------------------------------------------------- Quick guide */}
      {user.role !== "STAFF" && (
        <Stagger className="mt-6 grid gap-4 sm:grid-cols-3" gap={0.1}>
          {[
            { t: "1 · Create a department", d: "Set up the e-filing cabinet for each unit.", href: "/departments", tint: "from-brand/20 to-brand/[0.04]", dot: "bg-brand" },
            { t: "2 · Add your people", d: "Provision logins tied to that department.", href: "/users", tint: "from-sky-500/15 to-sky-500/[0.04]", dot: "bg-sky-500" },
            { t: "3 · File by year", d: "Tag every record with its filing year for instant retrieval.", href: "/documents/new", tint: "from-emerald-500/15 to-emerald-500/[0.04]", dot: "bg-emerald-500" },
          ].map((s) => (
            <StaggerItem key={s.t}>
              <Link
                href={s.href}
                className={`card card-hover block h-full bg-gradient-to-br ${s.tint} p-5`}
              >
                <p className="flex items-center gap-2 text-[13px] font-bold text-black">
                  <span className={`h-2 w-2 rounded-full ${s.dot}`} />
                  {s.t}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-ink-500">{s.d}</p>
                <span className="mt-3 inline-block text-[13px] font-semibold text-black transition group-hover:translate-x-1">
                  Open →
                </span>
              </Link>
            </StaggerItem>
          ))}
        </Stagger>
      )}
    </>
  );
}

/** Heading block shared by the two dashboard chart panels. */
function PanelHead({
  icon,
  iconClass,
  title,
  caption,
  action,
}: {
  icon: string;
  iconClass: string;
  title: string;
  caption: string;
  action?: ReactNode;
}) {
  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br text-lg ${iconClass}`}
            aria-hidden
          >
            {icon}
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold leading-tight text-black">{title}</h2>
            <p className="mt-0.5 truncate text-[12px] font-medium text-ink-400">{caption}</p>
          </div>
        </div>
        {action ? <span className="shrink-0 pt-1">{action}</span> : null}
      </div>
      <div className="my-4 h-px bg-gradient-to-r from-ink-100 via-ink-100/70 to-transparent" />
    </>
  );
}
