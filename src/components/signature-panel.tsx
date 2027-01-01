"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import SignaturePad from "@/components/signature-pad";
import { useToast } from "@/components/toast";
import { Badge, formatDateTime } from "@/components/ui";

// ---------------------------------------------------------------------------
// Digital signatures on a document.
//
//   • draw with finger/mouse/stylus or upload a signature image
//   • the signature is stamped as an immutable attestation: signer name, role,
//     time and IP address, all shown in the list and in the audit trail
//   • a personal copy can be kept so the next document is one click
// ---------------------------------------------------------------------------

type Existing = {
  id: string;
  userId: string | null;
  signerName: string;
  signerRole: string;
  image: string;
  source: "DRAWN" | "UPLOADED";
  note: string | null;
  ip: string | null;
  signedAt: string;
};

const ROLE_LABEL: Record<string, string> = {
  SUPER_ADMIN: "Super Admin",
  MANAGER: "Manager",
  DEPARTMENT_ADMIN: "Dept Admin",
  STAFF: "Staff",
};

export default function SignaturePanel({
  documentId,
  existing,
  signedAlready,
}: {
  documentId: string;
  existing: Existing[];
  signedAlready: boolean;
}) {
  const router = useRouter();
  const { push } = useToast();
  const reduce = useReducedMotion();

  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<string | null>(null);
  const [source, setSource] = useState<"DRAWN" | "UPLOADED">("DRAWN");
  const [note, setNote] = useState("");
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reuse the signature saved on the account, so repeat signing is one click.
  useEffect(() => {
    if (!open || value) return;
    fetch("/api/signatures/me")
      .then((r) => (r.ok ? r.json() : { signature: null }))
      .then((d) => {
        if (d.signature?.image && !value) {
          setValue(d.signature.image);
          setSource(d.signature.source ?? "DRAWN");
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function submit() {
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${documentId}/sign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: value,
          source,
          note: note.trim() || undefined,
          save: keep,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to sign this document.");
      push("success", "Signature recorded on this document");
      setOpen(false);
      setNote("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign this document.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-bold text-black">Signatures</h2>
          <Badge tone={existing.length ? "success" : "neutral"}>
            {existing.length}
          </Badge>
        </div>
        {!open && (
          <button type="button" onClick={() => setOpen(true)} className="btn-dark btn-sm">
            ✍ {signedAlready ? "Sign again" : "Sign this document"}
          </button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={reduce ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={reduce ? undefined : { opacity: 0, height: 0 }}
            className="mb-5 overflow-hidden"
          >
            <div className="space-y-3">
              <SignaturePad
                value={value}
                onChange={setValue}
                onModeChange={(m) => setSource(m === "upload" ? "UPLOADED" : "DRAWN")}
                height={180}
                disabled={busy}
              />

              <div>
                <label htmlFor="sig-note" className="label">
                  Note <span className="font-normal text-ink-400">(optional)</span>
                </label>
                <input
                  id="sig-note"
                  className="input"
                  maxLength={300}
                  placeholder="e.g. Reviewed and verified against the original waybill"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={busy}
                />
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-ink-50 p-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#FF9C08]"
                  checked={keep}
                  onChange={(e) => setKeep(e.target.checked)}
                  disabled={busy}
                />
                <span className="text-[12.5px] leading-snug text-ink-600">
                  Keep this as my saved signature so I can reuse it on other documents.
                </span>
              </label>

              {error && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-[12.5px] text-red-600" role="alert">
                  {error}
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void submit()}
                  disabled={!value || busy}
                  className="btn-primary px-4 py-2.5 disabled:opacity-50"
                >
                  {busy ? "Recording…" : "Apply my signature"}
                </button>
                <button
                  type="button"
                  onClick={() => { setOpen(false); setError(null); }}
                  disabled={busy}
                  className="btn-ghost px-4 py-2.5"
                >
                  Cancel
                </button>
              </div>
              <p className="text-[11.5px] leading-relaxed text-ink-400">
                Your signature is stored with your name, role, the exact time and your IP address.
                It cannot be edited or removed afterwards — that is what makes it evidence.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {existing.length ? (
        <ol className="space-y-3">
          {existing.map((s) => (
            <li key={s.id} className="flex items-start gap-3 rounded-lg border border-ink-100 p-3.5">
              <span className="grid h-14 w-24 shrink-0 place-items-center overflow-hidden rounded-md border border-dashed border-ink-200 bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.image} alt={`Signature of ${s.signerName}`} className="max-h-12 max-w-[88px] object-contain" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-black">
                  {s.signerName}{" "}
                  <span className="font-normal text-ink-400">· {ROLE_LABEL[s.signerRole] ?? s.signerRole}</span>
                </p>
                <p className="mt-0.5 text-[11.5px] text-ink-400">
                  {formatDateTime(s.signedAt)} · {s.source === "UPLOADED" ? "Uploaded image" : "Drawn"}
                  {s.ip ? ` · ${s.ip}` : ""}
                </p>
                {s.note && (
                  <p className="mt-1 break-words text-[12.5px] italic text-ink-600">“{s.note}”</p>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="rounded-lg bg-ink-50 px-4 py-4 text-center text-[13px] text-ink-500">
          No signatures yet — be the first to sign this record.
        </p>
      )}
    </section>
  );
}
