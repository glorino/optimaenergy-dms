import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { listArchive, purgeDueDocuments } from "@/lib/documents";
import { canSeeArchive } from "@/lib/brand";
import { PageHeader, Card, Badge, Empty, ProductBadge, formatBytes, formatDateTime } from "@/components/ui";
import RotatingCaption from "@/components/rotating-caption";
import { FadeIn } from "@/components/motion";
import RestoreButton from "@/components/restore-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Archive" };

const TYPE_LABELS: Record<string, string> = {
  WAYBILL: "Waybill", STOCK_REPORT: "Stock Report", SUPPLIER_LEASE: "Supplier Lease",
  INVOICE: "Invoice", RECEIPT: "Receipt", PURCHASE_ORDER: "Purchase Order",
  DELIVERY_NOTE: "Delivery Note", AGREEMENT: "Agreement", CORRESPONDENCE: "Correspondence",
  REGULATORY: "Regulatory", FINANCIAL: "Financial", HUMAN_RESOURCE: "Human Resource",
  OTHER: "Other",
};

export default async function ArchivePage() {
  const user = await requireSession();
  if (!canSeeArchive(user.role)) redirect("/dashboard?reason=forbidden");

  // Keep the bin honest: anything overdue is filed here first.
  await purgeDueDocuments().catch(() => 0);

  const rows = await listArchive();

  return (
    <>
      <PageHeader
        title="Permanent Archive"
        subtitle={
          <RotatingCaption
            className="text-sm text-ink-500"
            captions={[
              "Records that served their 30-day recycle period. They are never deleted — restore any of them to its folder at any time.",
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
          <Link href="/recycle-bin" className="btn-ghost px-4 py-2.5">
            🗑 Recycle Bin
          </Link>
        }
      />

      <div className="mb-5 rounded-xl border border-violet-200 bg-gradient-to-r from-violet-500/12 via-violet-500/[0.04] to-transparent px-4 py-3.5 text-[13px] leading-relaxed text-violet-900">
        <strong>Super Admin view.</strong> Nothing in the Archive can be deleted — only restored
        back to the department it came from. Every restore is written to the audit log.
      </div>

      {rows.length ? (
        <FadeIn>
          <Card padded={false} className="overflow-x-auto">
            <table className="hidden w-full text-left md:table">
              <thead>
                <tr className="border-b border-ink-100 bg-gradient-to-r from-violet-50/90 via-violet-50/50 to-transparent">
                  <Th>Reference</Th>
                  <Th>Title</Th>
                  <Th>Department</Th>
                  <Th>Product</Th>
                  <Th>Type</Th>
                  <Th>Archived</Th>
                  <Th className="text-right">Action</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {rows.map((d) => (
                  <tr key={d.id} className="transition hover:bg-violet-50/60">
                    <td className="px-4 py-3.5 align-top font-mono text-[12.5px] font-bold text-brand-700">
                      {d.reference}
                    </td>
                    <td className="max-w-[240px] px-4 py-3.5 align-top">
                      <p className="line-clamp-2 text-sm font-semibold text-black">{d.title}</p>
                      <p className="mt-0.5 text-xs text-ink-400">
                        {d.filing_year} · {formatBytes(Number(d.size_bytes))}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 align-top text-[13px] text-ink-600">
                      {d.department_name}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 align-top">
                      <ProductBadge product={d.product} />
                    </td>
                    <td className="px-4 py-3.5 align-top text-[13px] text-ink-600">
                      {TYPE_LABELS[d.document_type] ?? d.document_type}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 align-top text-[13px] text-ink-500">
                      {formatDateTime(d.purged_at)}
                      <Badge tone="violet" className="ml-2">Permanent</Badge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right align-top">
                      <RestoreButton documentId={d.id} fromArchive />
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
                    <Badge tone="violet">Permanent</Badge>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-black">{d.title}</p>
                  <p className="mt-1 text-xs text-ink-400">
                    {d.department_name} · archived {formatDateTime(d.purged_at)}
                  </p>
                  <div className="mt-3">
                    <RestoreButton
                      documentId={d.id}
                      fromArchive
                      className="btn-primary btn-sm w-full"
                    />
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </FadeIn>
      ) : (
        <Empty
          icon="🗄"
          title="The Archive is empty"
          description="Records that pass their 30-day recycle period arrive here automatically. They stay forever until a Super Admin restores them."
          action={
            <Link href="/recycle-bin" className="btn-ghost px-4 py-2.5">
              Open Recycle Bin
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
