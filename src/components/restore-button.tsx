"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/toast";

/** Restores a record from the Recycle Bin (or the Archive) to its folder. */
export default function RestoreButton({
  documentId,
  fromArchive = false,
  className = "btn-primary btn-sm",
}: {
  documentId: string;
  fromArchive?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const { push } = useToast();
  const [busy, setBusy] = useState(false);

  async function restore() {
    setBusy(true);
    try {
      const res = await fetch(`/api/documents/${documentId}/restore`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        push("error", data.error ?? "Could not restore the document.");
        return;
      }
      push("success", data.message ?? "Restored to its folder.");
      router.refresh();
    } catch {
      push("error", "Network error.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button onClick={restore} disabled={busy} className={className}>
      {busy ? "Restoring…" : fromArchive ? "↩ Restore to folder" : "↩ Restore"}
    </button>
  );
}
