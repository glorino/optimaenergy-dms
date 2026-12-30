import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { listRecycleBin, purgeDueDocuments } from "@/lib/documents";
import { canSeeRecycleBin, productLabel, RECYCLE_BIN_DAYS } from "@/lib/brand";
import { PageHeader, Card, Badge, Empty, ProductBadge, formatBytes, formatDateTime } from "@/components/ui";
import RotatingCaption from "@/components/rotating-caption";
import { FadeIn } from "@/components/motion";
import RestoreButton from "@/components/restore-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recycle Bin" };

const TYPE_LABELS: Record<string, string> = {
  WAYBILL: "Waybill", STOCK_REPORT: "Stock Report", SUPPLIER_LEASE: "Supplier Lease",
  INVOICE: "Invoice", RECEIPT: "Receipt", PURCHASE_ORDER: "Purchase Order",
  DELIVERY_NOTE: "Delivery Note", AGREEMENT: "Agreement", CORRESPONDENCE: "Correspondence",
  REGULATORY: "Regulatory", FINANCIAL: "Financial", HUMAN_RESOURCE: "Human Resource",
  OTHER: "Other",
};

export default async function RecycleBinPage() {
  const user = await requireSession();
  if (!canSeeRecycleBin(user.role)) redirect("/dashboard?reason=forbidden");

  // Opportunistic sweep: anything past its grace period moves to the Archive
  // the moment the bin is opened (the Vercel cron does the same hourly).
  await purgeDueDocuments().catch(() => 0);

  const rows = await listRecycleBin(user);

  return (
    <>
      <PageHeader
        title="Recycle Bin"
        subtitle={
          <RotatingCaption
            className="text-sm text-ink-500"
            captions={[
              `Deleted records wait here for ${RECYCLE_BIN_DAYS} days — restore any of them to their folder before they move permanently to the Archive.`,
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
          <Link href="/documents" className="btn-ghost px-4 py-2.5">
            ← Back to documents
          </Link>
        }
      />

      <div className="mb-5 rounded-xl border border-rose-200 bg-gradient-to-r from-rose-500/12 via-rose-500/[0.04] to-transparent px-4 py-3.5 text-[13px] leading-relaxed text-rose-900">
        <strong>How it works:</strong> deleting a record moves it here (nothing is destroyed).
        After {RECYCLE_BIN_DAYS} days it is moved automatically to the{" "}
        <Link href="/archive" className="font-bold underline">
          permanent Archive
        </Link>
        , which only the Super Admin can see — and from which it can always be restored.
      </div>

      {rows.length ? (
        <FadeIn>
          <Card padded={false} className="overflow-hidden">
            <table className="hidden w-full text-left md:table">
              <thead>
                <tr className="border-b border-ink-100 bg-gradient-to-r from-rose-50/90 via-rose-50/50 to-transparent">
                  <Th>Reference</Th>
                  <Th>Title</Th>
                  <Th>Department</Th>
                  <Th>Product</Th>
                  <Th>Deleted by</Th>
                  <Th>Deleted</Th>
                  <Th className="text-right">Auto-archives in</Th>
                  <Th className="text-right">Action</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {rows.map((d) => (
                  <tr key={d.id} className="transition hover:bg-rose-50/60">
                    <td className="px-4 py-3.5 align-top font-mono text-[12.5px] font-bold text-brand-700">
                      {d.reference}
                    </td>
                    <td className="max-w-[240px] px-4 py-3.5 align-top">
                      <p className="line-clamp-2 text-sm font-semibold text-black">{d.title}</p>
                      <p className="mt-0.5 text-xs text-ink-400">
                        {TYPE_LABELS[d.document_type] ?? d.document_type} · {d.filing_year} ·{" "}
                        {formatBytes(Number(d.size_bytes))}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 align-top text-[13px] text-ink-600">
                      {d.department_name}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 align-top">
                      <ProductBadge product={d.product} />
                    </td>
                    <td className="px-4 py-3.5 align-top text-[13px] text-ink-600">
                      {d.deleted_by_name ?? "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 align-top text-[13px] text-ink-500">
                      {formatDateTime(d.deleted_at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right align-top">
                      <Badge tone={d.days_left <= 5 ? "danger" : "warning"}>
                        {d.days_left} {d.days_left === 1 ? "day" : "days"}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right align-top">
                      <RestoreButton documentId={d.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Mobile */}
            <div className="divide-y divide-ink-100 md:hidden">
              {rows.map((d) => (
                <div key={d.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-mono text-[12px] font-bold text-brand-700">{d.reference}</span>
                    <Badge tone={d.days_left <= 5 ? "danger" : "warning"}>
                      {d.days_left}d left
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-black">{d.title}</p>
                  <p className="mt-1 text-xs text-ink-400">
                    {d.department_name} · deleted {formatDateTime(d.deleted_at)} by{" "}
                    {d.deleted_by_name ?? "—"}
                  </p>
                  <div className="mt-3">
                    <RestoreButton documentId={d.id} className="btn-primary btn-sm w-full" />
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </FadeIn>
      ) : (
        <Empty
          icon="🗑"
          title="The Recycle Bin is empty"
          description={`Deleted records appear here and stay restorable for ${RECYCLE_BIN_DAYS} days before they move to the permanent Archive.`}
          action={
            <Link href="/documents" className="btn-ghost px-4 py-2.5">
              Browse documents
            </Link>
          }
        />
      )}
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
