"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/toast";

export default function DocumentActions({
  documentId,
  reference,
  canEdit,
  canDelete,
  canDownload,
  status,
}: {
  documentId: string;
  reference: string;
  canEdit: boolean;
  canDelete: boolean;
  canDownload: boolean;
  status: string;
}) {
  const router = useRouter();
  const { push } = useToast();
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);

  async function copyReference() {
    try {
      await navigator.clipboard.writeText(reference);
      push("success", "Reference copied to clipboard.");
    } catch {
      push("error", "Could not copy — your browser blocked it.");
    }
    setMenu(false);
  }

  async function setStatus(next: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/documents/${documentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        push("error", data.error ?? "Could not update the document.");
        return;
      }
      push("success", `Marked as ${next.replace(/_/g, " ").toLowerCase()}.`);
      router.refresh();
    } catch {
      push("error", "Network error.");
    } finally {
      setBusy(false);
      setMenu(false);
    }
  }

  async function archive() {
    if (!confirm("Archive this document? It will remain searchable but marked as archived.")) return;
    await setStatus("ARCHIVED");
  }

  async function remove() {
    if (
      !confirm(
        `Move ${reference} to the Recycle Bin?\n\nIt stays restorable for 30 days, then moves permanently to the Archive.`,
      )
    )
      return;
    setBusy(true);
    try {
      const res = await fetch(`/api/documents/${documentId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        push("error", data.error ?? "Could not delete the document.");
        return;
      }
      push("success", data.message ?? "Moved to the Recycle Bin.");
      router.push("/recycle-bin");
      router.refresh();
    } catch {
      push("error", "Network error.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {canDownload ? (
        <a href={`/api/documents/${documentId}/download`} className="btn-primary px-4 py-2.5 no-print">
          ⬇ Download
        </a>
      ) : (
        <a
          href={`/api/documents/${documentId}/download?view=1`}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-ghost px-4 py-2.5 no-print"
          title="This record is view only"
        >
          👁 View
        </a>
      )}

      {(canEdit || canDelete) && (
        <div className="relative no-print">
          <button
            onClick={() => setMenu((m) => !m)}
            disabled={busy}
            className="btn-dark px-4 py-2.5"
            aria-expanded={menu}
          >
            {busy ? "Working…" : "Actions ▾"}
          </button>

          {menu && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setMenu(false)} />
              <div className="absolute right-0 z-50 mt-2 w-56 overflow-hidden rounded-lg border border-ink-100 bg-white py-1.5 shadow-pop">
                <MenuItem onClick={copyReference}>⧉ Copy reference</MenuItem>
                {canEdit && status !== "ACTIVE" && (
                  <MenuItem onClick={() => setStatus("ACTIVE")}>✓ Mark active</MenuItem>
                )}
                {canEdit && status !== "PENDING_REVIEW" && (
                  <MenuItem onClick={() => setStatus("PENDING_REVIEW")}>… Mark pending review</MenuItem>
                )}
                {canEdit && status !== "ARCHIVED" && (
                  <MenuItem onClick={archive}>📦 Archive</MenuItem>
                )}
                {canDelete && (
                  <>
                    <div className="my-1.5 h-px bg-ink-100" />
                    <MenuItem onClick={remove} danger>
                      🗑 Move to Recycle Bin
                    </MenuItem>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

function MenuItem({
  children,
  onClick,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`block w-full px-4 py-2.5 text-left text-[13px] font-semibold transition ${
        danger ? "text-red-600 hover:bg-red-50" : "text-ink-700 hover:bg-ink-50"
      }`}
    >
      {children}
    </button>
  );
}
