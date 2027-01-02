import Link from "next/link";
import { requireSession } from "@/lib/auth";
import { listDocuments, availableYears } from "@/lib/documents";
import { folderTrees, folderChain } from "@/lib/folders";
import { sql } from "@/lib/db";
import { DOCUMENT_TYPES, DOCUMENT_STATUSES, PRODUCTS, isAdminRole, productLabel } from "@/lib/brand";
import { canDownloadDocument } from "@/lib/rbac";
import { PageHeader, Card, Badge, Empty, ProductBadge, formatBytes, formatDate } from "@/components/ui";
import { FadeIn } from "@/components/motion";
import RotatingCaption from "@/components/rotating-caption";
import Pagination from "@/components/pagination";
import YearFilter from "@/components/year-filter";
import DocumentFilters from "@/components/document-filters";
import FolderBrowser from "@/components/folder-browser";
import DraggableRow from "@/components/draggable-row";

export const dynamic = "force-dynamic";

export const metadata = { title: "Documents" };

const TYPE_LABELS = Object.fromEntries(DOCUMENT_TYPES.map((t) => [t.value, t.label]));
const STATUS_TONES: Record<string, string> = {
  ACTIVE: "success", PENDING_REVIEW: "warning", ARCHIVED: "neutral", SUPERSEDED: "muted",
};

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireSession();
  const sp = await searchParams;

  const str = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };

  const year = str("year") ? Number(str("year")) : null;
  const page = str("page") ? Math.max(1, Number(str("page"))) : 1;
  const folderId = str("folder") || null;
  const unfiled = str("unfiled") === "1";

  const filters = {
    year,
    departmentId: str("department") || null,
    type: str("type") || null,
    product: str("product") || null,
    status: str("status") || null,
    q: str("q") || "",
    page,
    pageSize: 15,
    sort: (str("sort") as "newest" | "oldest" | "title" | "year") || "newest",
    folderId: folderId && !unfiled ? folderId : null,
    unfiled: unfiled,
  };

  const [result, years, departments, trees, chain] = await Promise.all([
    listDocuments(user, filters),
    availableYears(user),
    isAdminRole(user.role)
      ? sql`SELECT id, name FROM departments WHERE is_active ORDER BY name`
      : Promise.resolve(
          user.departmentId
            ? [{ id: user.departmentId, name: user.departmentName }]
            : [],
        ),
    folderTrees(user),
    folderId ? folderChain(folderId) : Promise.resolve([]),
  ]);

  const allYears = [...new Set([...years, new Date().getFullYear()])].sort((a, b) => b - a);

  // A department filter (Departments → "View files") scopes the folder panel
  // as well — only that department's folders and counts are shown, never the
  // trees of other departments (client correction).
  const scopedTrees = filters.departmentId
    ? trees.filter((t) => t.departmentId === filters.departmentId)
    : trees;

  const activeFilterCount = [
    year, filters.departmentId, filters.type, filters.product, filters.status, filters.q,
    folderId, unfiled ? "unfiled" : null,
  ].filter(Boolean).length;

  /** `All documents / Department / Folder / Sub-folder` */
  const crumbs = chain.length
    ? [
        { label: "All documents", href: "/documents" },
        ...chain.map((c, i) => ({
          label: c.name,
          href: `/documents?folder=${c.id}`,
          last: i === chain.length - 1,
        })),
      ]
    : null;

  return (
    <>
      <PageHeader
        title="Documents"
        subtitle={
          <RotatingCaption
            className="text-sm text-ink-500"
            captions={[
              isAdminRole(user.role)
                ? "Every filed record across all departments."
                : `Records filed in ${user.departmentName ?? "your department"}.`,
              "Every AGO and PMS record — filed, secured and one search away.",
              "Waybills, stock reports and supplier leases, organised by year.",
              "File once. Find instantly — by year, type, product or reference.",
              "Use the year filter to jump straight to a filing period.",
              "Download where permitted — view-only records open in the browser.",
              "Secured by design — every view and download is logged.",
            ]}
          />
        }
        actions={
          <>
            <YearFilter options={allYears} current={year} />
            <Link href="/documents/new" className="btn-primary px-4 py-2.5">
              ＋ File document
            </Link>
          </>
        }
      />

      <DocumentFilters
        departments={(departments as Array<{ id: string; name: string }>).map((d) => ({
          value: d.id,
          label: d.name,
        }))}
        types={DOCUMENT_TYPES.map((t) => ({ value: t.value, label: t.label }))}
        products={PRODUCTS.map((p) => ({ value: p.value, label: productLabel(p.value, true) }))}
        statuses={DOCUMENT_STATUSES.map((s) => ({ value: s.value, label: s.label }))}
        activeCount={activeFilterCount}
      />

      {/* Folder breadcrumb — only when a folder is open */}
      {crumbs && (
        <nav aria-label="Folder path" className="mt-4 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px]">
          {crumbs.map((c, i) => (
            <span key={c.href + i} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-ink-300">/</span>}
              {"last" in c && c.last ? (
                <span className="font-semibold text-black">{c.label}</span>
              ) : (
                <Link href={c.href} className="text-ink-500 hover:text-brand-600 hover:underline">
                  {c.label}
                </Link>
              )}
            </span>
          ))}
        </nav>
      )}

      <div className="mt-5 grid items-start gap-6 lg:grid-cols-[264px_minmax(0,1fr)]">
        {/* Folder tree — creation is open to every role; scoped to the active
            department filter when one is set */}
        <aside className="lg:sticky lg:top-24">
          <FolderBrowser
            trees={scopedTrees}
            currentFolder={folderId && !unfiled ? folderId : null}
            unfiled={unfiled}
            defaultDepartmentId={user.departmentId ?? filters.departmentId ?? scopedTrees[0]?.departmentId ?? null}
          />
        </aside>

        <div className="min-w-0">
      <div className="flex items-baseline justify-between">
        <p className="text-[13px] text-ink-500">
          <span className="font-bold text-black">{result.total.toLocaleString()}</span>{" "}
          {result.total === 1 ? "document" : "documents"}
          {unfiled ? " unfiled" : ""}
          {year ? ` filed in ${year}` : ""}
          {result.total > 0 && (
            <> · page {result.page} of {result.pageCount}</>
          )}
        </p>
      </div>

      <div className="mt-4">
        {result.rows.length ? (
          <FadeIn>
            <Card padded={false} className="overflow-hidden">
              {/* Desktop table — horizontally scrollable when it gets tight */}
              <div className="overflow-x-auto">
              <table className="hidden w-full text-left md:table">
                <thead>
                  <tr className="border-b border-ink-100 bg-gradient-to-r from-ink-50/90 via-ink-50/60 to-brand/[0.08]">
                    <Th>Reference</Th>
                    <Th>Title</Th>
                    <Th>Product</Th>
                    <Th>Department</Th>
                    <Th className="hidden lg:table-cell">Type</Th>
                    <Th className="hidden lg:table-cell">Year</Th>
                    <Th className="hidden xl:table-cell">Size</Th>
                    <Th>Status</Th>
                    <Th className="hidden xl:table-cell">Filed</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {result.rows.map((d) => {
                    const downloadable = canDownloadDocument(user, d);
                    return (
                      <DraggableRow
                        key={d.id}
                        id={d.id}
                        className="group transition hover:bg-brand/[0.05]"
                      >
                        <td className="px-4 py-3.5 align-top">
                          <Link
                            href={`/documents/${d.id}`}
                            draggable={false}
                            className="font-mono text-[12.5px] font-bold text-brand-700 hover:underline"
                          >
                            {d.reference}
                          </Link>
                        </td>
                        <td className="max-w-[260px] px-4 py-3.5 align-top">
                          <Link href={`/documents/${d.id}`} draggable={false} className="block">
                            <span className="line-clamp-2 text-sm font-semibold text-black group-hover:underline">
                              {d.title}
                            </span>
                            {d.counterparty && (
                              <span className="mt-0.5 block truncate text-xs text-ink-400">
                                {d.counterparty}
                              </span>
                            )}
                            {d.folder_name && (
                              <span className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-ink-400">
                                <svg viewBox="0 0 24 24" className="h-3 w-3 shrink-0" aria-hidden>
                                  <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h9A1.5 1.5 0 0 1 21 10v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V7.5Z" fill="currentColor" fillOpacity=".2" stroke="currentColor" strokeWidth="1.4" />
                                </svg>
                                {d.folder_name}
                              </span>
                            )}
                          </Link>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 align-top">
                          <ProductBadge product={d.product} />
                          <span className="mt-1 block text-[10.5px] text-ink-400">
                            {productLabel(d.product).split(" — ")[1] ?? ""}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 align-top text-[13px] text-ink-600">
                          {d.department_name}
                        </td>
                        <td className="hidden px-4 py-3.5 align-top text-[13px] text-ink-600 lg:table-cell">
                          {TYPE_LABELS[d.document_type] ?? d.document_type}
                        </td>
                        <td className="hidden px-4 py-3.5 align-top lg:table-cell">
                          <span className="text-[13px] font-bold text-black">{d.filing_year}</span>
                        </td>
                        <td className="hidden px-4 py-3.5 align-top text-[13px] text-ink-500 xl:table-cell">
                          {formatBytes(Number(d.size_bytes))}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <Badge tone={STATUS_TONES[d.status] ?? "neutral"}>
                            {d.status.replace(/_/g, " ")}
                          </Badge>
                          {(d.access_level ?? "VIEW_DOWNLOAD") === "VIEW_ONLY" && (
                            <Badge tone="warning" className="ml-1">View only</Badge>
                          )}
                        </td>
                        <td className="hidden whitespace-nowrap px-4 py-3.5 align-top text-[13px] text-ink-500 xl:table-cell">
                          {formatDate(d.filing_date)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right align-top">
                          {downloadable ? (
                            <a
                              href={`/api/documents/${d.id}/download`}
                              draggable={false}
                              className="btn-ghost btn-sm"
                              title={`Download ${d.file_name}`}
                            >
                              ⬇ Download
                            </a>
                          ) : (
                            <a
                              href={`/api/documents/${d.id}/download?view=1`}
                              draggable={false}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn-ghost btn-sm"
                              title="Open the record in the browser"
                            >
                              👁 View
                            </a>
                          )}
                        </td>
                      </DraggableRow>
                    );
                  })}
                </tbody>
              </table>
              </div>

              {/* Mobile cards */}
              <div className="divide-y divide-ink-100 md:hidden">
                {result.rows.map((d) => {
                  const downloadable = canDownloadDocument(user, d);
                  return (
                    <div key={d.id} className="p-4">
                      <Link href={`/documents/${d.id}`} className="block">
                        <div className="flex items-start justify-between gap-3">
                          <span className="font-mono text-[12px] font-bold text-brand-700">
                            {d.reference}
                          </span>
                          <Badge tone={STATUS_TONES[d.status] ?? "neutral"}>
                            {d.status.replace(/_/g, " ")}
                          </Badge>
                        </div>
                        <p className="mt-1.5 text-sm font-semibold text-black">{d.title}</p>
                        <p className="mt-1 text-xs text-ink-400">
                          {d.department_name} · {TYPE_LABELS[d.document_type] ?? d.document_type} ·{" "}
                          {d.filing_year} · {formatBytes(Number(d.size_bytes))}
                        </p>
                        {d.folder_name && (
                          <p className="mt-1 flex items-center gap-1 text-[11px] text-ink-400">
                            <svg viewBox="0 0 24 24" className="h-3 w-3 shrink-0" aria-hidden>
                              <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h9A1.5 1.5 0 0 1 21 10v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V7.5Z" fill="currentColor" fillOpacity=".2" stroke="currentColor" strokeWidth="1.4" />
                            </svg>
                            {d.folder_name}
                          </p>
                        )}
                        <div className="mt-2">
                          <ProductBadge product={d.product} full />
                        </div>
                      </Link>
                      <div className="mt-3 flex gap-2">
                        {downloadable ? (
                          <a href={`/api/documents/${d.id}/download`} className="btn-ghost btn-sm flex-1">
                            ⬇ Download
                          </a>
                        ) : (
                          <a
                            href={`/api/documents/${d.id}/download?view=1`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-ghost btn-sm flex-1"
                          >
                            👁 View
                          </a>
                        )}
                        <a href={`/documents/${d.id}`} className="btn-dark btn-sm flex-1">
                          Open →
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </FadeIn>
        ) : (
          <Empty
            icon="🔍"
            title={activeFilterCount ? "No documents match these filters" : "No documents filed yet"}
            description={
              activeFilterCount
                ? "Try clearing the year or department filter, or search for a different term."
                : "Filed documents will appear here, organised by department and year."
            }
            action={
              activeFilterCount ? (
                <Link href="/documents" className="btn-ghost px-4 py-2.5">
                  Clear all filters
                </Link>
              ) : user.role !== "STAFF" ? (
                <Link href="/documents/new" className="btn-primary px-4 py-2.5">
                  ＋ File a document
                </Link>
              ) : undefined
            }
          />
        )}
      </div>

      <Pagination page={result.page} pageCount={result.pageCount} total={result.total} />
        </div>
      </div>
    </>
  );
}

function Th({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <th className={`px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-ink-400 ${className}`}>
      {children}
    </th>
  );
}
