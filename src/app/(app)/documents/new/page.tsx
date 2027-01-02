import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { sql } from "@/lib/db";
import { DOCUMENT_TYPES, PRODUCTS, isAdminRole } from "@/lib/brand";
import { PageHeader, Alert } from "@/components/ui";
import RotatingCaption from "@/components/rotating-caption";
import UploadForm from "./upload-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "File a document" };

export default async function NewDocumentPage({
  searchParams,
}: {
  searchParams: Promise<{ department?: string; year?: string }>;
}) {
  const user = await requireSession();
  const sp = await searchParams;

  const departments = (await sql`
    SELECT id, name, code FROM departments WHERE is_active ORDER BY name
  `) as unknown as Array<{ id: string; name: string; code: string }>;

  // Staff may only file into their own department.
  const visible = isAdminRole(user.role)
    ? departments
    : departments.filter((d) => d.id === user.departmentId);

  if (!visible.length) {
    return (
      <>
        <PageHeader title="File a document" />
        <Alert tone="warning" title="No department available">
          You are not assigned to an active department, so you cannot file documents yet.
          Ask a Manager to assign you to a department.
        </Alert>
      </>
    );
  }

  const defaultDept =
    (sp.department && visible.find((d) => d.id === sp.department)?.id) ||
    user.departmentId ||
    visible[0].id;

  const currentYear = new Date().getFullYear();

  return (
    <>
      <PageHeader
        title="File a document"
        subtitle={
          <RotatingCaption
            className="text-sm text-ink-500"
            captions={[
              "Upload a record and tag it with its department, type and filing year.",
              "Every AGO and PMS record — filed, secured and one search away.",
              "From the archive binder to the cloud — nothing gets lost.",
              "Department-scoped e-filing with a complete audit trail.",
              "File once. Find instantly — by year, type, product or reference.",
              "Your records, your department, your permissions.",
              "Secured by design — every view and download is logged.",
            ]}
          />
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <UploadForm
          departments={visible}
          defaultDepartmentId={defaultDept}
          types={DOCUMENT_TYPES.map((t) => ({ value: t.value, label: t.label }))}
          products={PRODUCTS.map((p) => ({ value: p.value, label: p.label, full: p.full }))}
          defaultYear={sp.year ? Number(sp.year) : currentYear}
          currentUserName={user.name}
          canSetAccess={isAdminRole(user.role)}
        />

        <aside className="space-y-4">
          <div className="card p-5">
            <h2 className="text-[13px] font-bold uppercase tracking-wider text-ink-400">
              Filing tips
            </h2>
            <ul className="mt-3 space-y-3 text-[13px] leading-relaxed text-ink-600">
              <li className="flex gap-2.5">
                <span className="mt-0.5 text-brand">●</span>
                <span>
                  <strong>Reference is auto-generated</strong> as{" "}
                  <code className="rounded bg-ink-100 px-1 py-0.5 text-[11px]">
                    OPT/DEPT/TYPE/YEAR/0001
                  </code>
                  — no need to invent one.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-0.5 text-brand">●</span>
                <span>
                  <strong>Filing year</strong> drives the year filter across the whole
                  system. Use the year the record belongs to, not today.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-0.5 text-brand">●</span>
                <span>
                  <strong>AGO / PMS</strong> should be set for fuel records so waybills
                  and stock reports stay separable.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-0.5 text-brand">●</span>
                <span>
                  <strong>Counterparty</strong> captures the supplier or customer on the
                  face of the file — search matches on it.
                </span>
              </li>
            </ul>
          </div>

          <div className="card bg-black p-5 text-white">
            <h3 className="text-[13px] font-bold uppercase tracking-wider text-brand">
              Security
            </h3>
            <p className="mt-2.5 text-[13px] leading-relaxed text-ink-300">
              Every upload is recorded in the audit log against your account, with
              your IP address and a SHA-256 checksum of the file for integrity.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
