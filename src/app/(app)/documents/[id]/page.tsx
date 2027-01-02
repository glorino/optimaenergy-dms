import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { getDocument } from "@/lib/documents";
import { folderChain } from "@/lib/folders";
import { listDocumentSignatures } from "@/lib/signatures";
import { canEditDocument, canDeleteDocument, canDownloadDocument, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { DOCUMENT_TYPES, DOCUMENT_STATUSES, isGlobalRole, productLabel, ACCESS_LEVELS } from "@/lib/brand";
import {
  PageHeader, Card, Badge, ProductBadge, formatBytes, formatDate, formatDateTime, Alert,
} from "@/components/ui";
import { FadeIn, RiseCard } from "@/components/motion";
import DocumentActions from "./document-actions";
import VersionUpload from "./version-upload";
import SignaturePanel from "@/components/signature-panel";

export const dynamic = "force-dynamic";

const TYPE_LABELS = Object.fromEntries(DOCUMENT_TYPES.map((t) => [t.value, t.label]));
const STATUS_TONE: Record<string, string> = {
  ACTIVE: "success", PENDING_REVIEW: "warning", ARCHIVED: "neutral", SUPERSEDED: "muted",
};

export default async function DocumentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireSession();
  const { id } = await params;

  let doc;
  try {
    doc = await getDocument(user, id);
  } catch (err) {
    if (err instanceof AuthError) redirect("/login?reason=forbidden");
    throw err;
  }

  if (!doc) notFound();

  const [versions, activity, signatures, folderPath] = await Promise.all([
    sql`
      SELECT v.id, v.version, v.file_name, v.size_bytes, v.note, v.created_at,
             u.name AS author
      FROM document_versions v
      LEFT JOIN users u ON u.id = v.created_by
      WHERE v.document_id = ${id}
      ORDER BY v.version DESC
    `,
    sql`
      SELECT action, summary, actor_name, created_at, ip_address
      FROM audit_logs
      WHERE entity_type = 'document' AND entity_id = ${id}
      ORDER BY created_at DESC
      LIMIT 12
    `,
    listDocumentSignatures(id),
    doc.folder_id ? folderChain(doc.folder_id) : Promise.resolve([]),
  ]);

  const canEdit = canEditDocument(user, doc);
  const canDelete = canDeleteDocument(user, doc);
  const canDownload = canDownloadDocument(user, doc);
  const viewOnly = (doc.access_level ?? "VIEW_DOWNLOAD") === "VIEW_ONLY";
  const accessMeta = ACCESS_LEVELS.find((a) => a.value === (doc.access_level ?? "VIEW_DOWNLOAD"));

  const rows: Array<[string, React.ReactNode]> = [
    ["Reference", <span key="r" className="font-mono font-bold text-brand-700">{doc.reference}</span>],
    ["Department", doc.department_name],
    [
      "Folder",
      folderPath.length ? (
        <span key="f" className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {folderPath.map((f, i) => (
            <span key={f.id} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-ink-300">/</span>}
              <Link href={`/documents?folder=${f.id}`} className="text-brand-700 hover:underline">
                {f.name}
              </Link>
            </span>
          ))}
        </span>
      ) : (
        <span key="f" className="text-ink-400">Unfiled</span>
      ),
    ],
    ["Document type", TYPE_LABELS[doc.document_type] ?? doc.document_type],
    ["Product", <span key="p" className="font-semibold">{productLabel(doc.product)}</span>],
    [
      "Access level",
      <span key="a" className="inline-flex items-center gap-2">
        <Badge tone={viewOnly ? "warning" : "success"}>
          {viewOnly ? "View only" : "View & download"}
        </Badge>
        <span className="text-xs text-ink-400">{accessMeta?.hint}</span>
      </span>,
    ],
    ["Filing year", <Badge key="y" tone="brand">{String(doc.filing_year)}</Badge>],
    ["Filing date", formatDate(doc.filing_date)],
    ...(doc.period_start || doc.period_end
      ? ([["Period", `${formatDate(doc.period_start)} → ${formatDate(doc.period_end)}`]] as Array<[string, React.ReactNode]>)
      : []),
    ["Counterparty", doc.counterparty || "—"],
    ["Confidentiality", <Badge key="c" tone={doc.confidentiality === "RESTRICTED" || doc.confidentiality === "CONFIDENTIAL" ? "danger" : "neutral"}>{doc.confidentiality}</Badge>],
    ["Uploaded by", doc.uploader_name || "—"],
    ["Filed", formatDateTime(doc.created_at)],
    ["Last updated", formatDateTime(doc.updated_at)],
    ["Size", formatBytes(Number(doc.size_bytes))],
    ["Version", `v${doc.version}`],
    ["Downloads", String(doc.download_count)],
    ["SHA-256", <code key="s" className="block break-all text-[11px] text-ink-400">{doc.sha256 ?? "—"}</code>],
  ];

  return (
    <>
      <div className="mb-5 no-print">
        <Link
          href="/documents"
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-500 hover:text-black"
        >
          ← Back to documents
        </Link>
      </div>

      <PageHeader
        title={doc.title}
        actions={
          <DocumentActions
            documentId={doc.id}
            reference={doc.reference}
            canEdit={canEdit}
            canDelete={canDelete}
            canDownload={canDownload}
            status={doc.status}
          />
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[doc.status] ?? "neutral"}>{doc.status.replace(/_/g, " ")}</Badge>
        <Badge tone="brand">{doc.filing_year}</Badge>
        <ProductBadge product={doc.product} full />
        <Badge tone="neutral">{TYPE_LABELS[doc.document_type] ?? doc.document_type}</Badge>
        {signatures.length > 0 && (
          <Badge tone="success">✍ {signatures.length} {signatures.length === 1 ? "signature" : "signatures"}</Badge>
        )}
        {viewOnly && <Badge tone="warning">👁 View only — download disabled</Badge>}
        {doc.confidentiality !== "INTERNAL" && doc.confidentiality !== "PUBLIC" && (
          <Badge tone="danger">{doc.confidentiality}</Badge>
        )}
        {doc.tags?.length > 0 && (
          <span className="flex flex-wrap gap-1.5">
            {doc.tags.map((t) => (
              <span key={t} className="rounded-full bg-ink-100 px-2.5 py-0.5 text-[11px] font-semibold text-ink-600">
                #{t}
              </span>
            ))}
          </span>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        {/* ------------------------------------------------- Main column */}
        <div className="space-y-6">
          {/* Description — spelled out for every viewer, exactly as it was
              filled in at upload time (client correction: it must show for
              all users who open the record). */}
          <FadeIn className="card p-5 sm:p-6">
            <h2 className="mb-3 text-base font-bold text-black">Description</h2>
            {doc.description ? (
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-700">
                {doc.description}
              </p>
            ) : (
              <p className="text-sm text-ink-400">
                No description was provided for this record.
              </p>
            )}
          </FadeIn>

          <FadeIn className="card p-5 sm:p-6">
            <h2 className="mb-4 text-base font-bold text-black">Record details</h2>
            <dl className="grid gap-x-6 gap-y-3.5 sm:grid-cols-2">
              {rows.map(([label, value]) => (
                <div key={label} className="border-b border-ink-50 pb-3">
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-400">
                    {label}
                  </dt>
                  <dd className="mt-1 text-sm text-black">{value}</dd>
                </div>
              ))}
            </dl>
          </FadeIn>

          <FadeIn delay={0.06}>
            <SignaturePanel
              documentId={doc.id}
              existing={signatures}
              signedAlready={signatures.some((s) => s.userId === user.id)}
            />
          </FadeIn>

          <FadeIn delay={0.08} className="card p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-black">Version history</h2>
              <div className="flex items-center gap-2">
                <Badge tone="neutral">v{doc.version}</Badge>
                {canEdit && <VersionUpload documentId={doc.id} />}
              </div>
            </div>

            <ol className="space-y-3">
              {/* The live file — always version N. */}
              <li className="flex items-start gap-3 rounded-lg border border-ink-100 bg-ink-50/60 p-3.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-black text-[11px] font-extrabold text-brand">
                  v{doc.version}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-black">{doc.file_name}</p>
                  <p className="mt-0.5 text-xs text-ink-400">
                    {formatBytes(Number(doc.size_bytes))} · {doc.uploader_name || "Unknown"} ·{" "}
                    {formatDateTime(doc.updated_at)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge tone="success">Current</Badge>
                  <a
                    href={
                      canDownload
                        ? `/api/documents/${doc.id}/download`
                        : `/api/documents/${doc.id}/download?view=1`
                    }
                    target={canDownload ? undefined : "_blank"}
                    rel="noopener noreferrer"
                    className="text-[13px] font-bold text-brand-700 hover:underline"
                    title={canDownload ? "Download current file" : "Open current file"}
                  >
                    {canDownload ? "⬇" : "👁"}
                  </a>
                </div>
              </li>

              {(
                versions as unknown as Array<Record<string, unknown>>
              ).map((v) => (
                <li key={String(v.id)} className="flex items-start gap-3 rounded-lg border border-ink-100 p-3.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-ink-100 text-[11px] font-extrabold text-ink-600">
                    v{String(v.version)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold text-black">{String(v.file_name)}</p>
                    <p className="mt-0.5 text-xs text-ink-400">
                      {formatBytes(Number(v.size_bytes))} · {String(v.author ?? "Unknown")} ·{" "}
                      {formatDateTime(String(v.created_at))}
                    </p>
                    {v.note ? (
                      <p className="mt-1 text-xs text-ink-500">{`Change note: ${String(v.note)}`}</p>
                    ) : null}
                  </div>
                  <a
                    href={`/api/documents/${doc.id}/versions/${String(v.version)}/download${
                      canDownload ? "" : "?view=1"
                    }`}
                    target={canDownload ? undefined : "_blank"}
                    rel="noopener noreferrer"
                    className="shrink-0 text-[13px] font-bold text-brand-700 hover:underline"
                    title={canDownload ? "Download this version" : "Open this version"}
                  >
                    {canDownload ? "⬇" : "👁"}
                  </a>
                </li>
              ))}
            </ol>

            {!(versions as unknown as Array<unknown>).length && (
              <p className="mt-3 rounded-lg bg-ink-50 px-4 py-3 text-center text-[13px] text-ink-500">
                Original upload — no later versions yet.
              </p>
            )}
          </FadeIn>
        </div>

        {/* ------------------------------------------------- Side column */}
        <aside className="space-y-6">
          <RiseCard className="card p-5 sm:p-6">
            <h2 className="mb-4 text-base font-bold text-black">File</h2>
            <div className="rounded-lg bg-ink-50 p-4">
              <div className="flex items-start gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-black text-brand">
                  {doc.mime_type === "application/pdf" ? "📕" : "📄"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-black">{doc.file_name}</p>
                  <p className="mt-0.5 text-xs text-ink-400">
                    {doc.mime_type} · {formatBytes(Number(doc.size_bytes))}
                  </p>
                </div>
              </div>
            </div>

            {canDownload ? (
              <>
                <a href={`/api/documents/${doc.id}/download`} className="btn-primary mt-4 w-full py-2.5">
                  ⬇ Download file
                </a>
                <a
                  href={`/api/documents/${doc.id}/download?view=1`}
                  className="btn-ghost mt-2 w-full py-2.5"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  👁 View in browser
                </a>
              </>
            ) : (
              <>
                <a
                  href={`/api/documents/${doc.id}/download?view=1`}
                  className="btn-primary mt-4 w-full py-2.5"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  👁 Open record
                </a>
                <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2.5 text-center text-[12px] font-medium leading-snug text-amber-800 ring-1 ring-inset ring-amber-500/25">
                  This record is <strong>view only</strong> — the file cannot be downloaded.
                </p>
              </>
            )}

            <p className="mt-3 text-center text-[11px] leading-relaxed text-ink-400">
              Access is checked against your department on every request.
            </p>
          </RiseCard>

          <Card>
            <h2 className="mb-4 text-base font-bold text-black">Activity</h2>
            {(activity as unknown as Array<Record<string, unknown>>).length ? (
              <ol className="space-y-3.5">
                {(activity as unknown as Array<Record<string, unknown>>).map((a, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand" />
                    <div className="min-w-0">
                      <p className="text-[13px] leading-snug text-ink-700">
                        <strong className="text-black">{String(a.actor_name ?? "System")}</strong>{" "}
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
              <p className="text-[13px] text-ink-400">No activity recorded.</p>
            )}
          </Card>

          {!isGlobalRole(user.role) && doc.department_id !== user.departmentId && (
            <Alert tone="warning">You are viewing a record outside your department.</Alert>
          )}
        </aside>
      </div>
    </>
  );
}
