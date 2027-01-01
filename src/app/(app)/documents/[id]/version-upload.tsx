"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/toast";
import { formatBytes } from "@/components/ui";

/**
 * Files a new version of the open record: pick a file, optionally note what
 * changed, send. The previous file is archived into version history by the
 * API, so nothing is ever overwritten without a trace.
 */
export default function VersionUpload({ documentId }: { documentId: string }) {
  const router = useRouter();
  const { push } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!picked) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", picked);
      if (note.trim()) fd.set("note", note.trim());
      const res = await fetch(`/api/documents/${documentId}/versions`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        push("error", data.error ?? "Could not save the new version.");
        return;
      }
      push("success", `Filed as v${data.version} — the department has been notified.`);
      setPicked(null);
      setNote("");
      router.refresh();
    } catch {
      push("error", "Network error.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const accept =
    ".pdf,.png,.jpg,.jpeg,.webp,.tiff,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip";

  if (!picked) {
    return (
      <>
        <input
          ref={fileRef}
          type="file"
          accept={accept}
          className="hidden"
          onChange={(e) => setPicked(e.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="btn-ghost px-3 py-1.5 text-[13px]"
          title="Replace the file while keeping every earlier version in history"
        >
          ⬆ New version
        </button>
      </>
    );
  }

  return (
    <div className="no-print mt-3 rounded-lg border border-brand/30 bg-brand/[0.05] p-3.5">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 break-words text-[13px] font-semibold text-black">
          {picked.name}{" "}
          <span className="font-normal text-ink-400">({formatBytes(picked.size)})</span>
        </p>
        <button
          type="button"
          onClick={() => {
            setPicked(null);
            setNote("");
          }}
          className="shrink-0 text-[13px] font-semibold text-ink-400 hover:text-black"
        >
          ✕
        </button>
      </div>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        placeholder="What changed? (optional note shown in history)"
        className="input mt-2.5 w-full py-2 text-[13px]"
      />
      <div className="mt-2.5 flex items-center justify-end gap-2">
        <span className="mr-auto text-[11px] leading-snug text-ink-400">
          The current file moves into version history — nothing is lost.
        </span>
        <button
          type="button"
          onClick={submit}
          disabled={busy}
          className="btn-dark px-3.5 py-2 text-[13px]"
        >
          {busy ? "Saving…" : "File version"}
        </button>
      </div>
    </div>
  );
}
