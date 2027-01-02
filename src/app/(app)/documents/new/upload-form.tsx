"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Alert } from "@/components/ui";
import { useToast } from "@/components/toast";
import SignaturePad from "@/components/signature-pad";

interface Opt {
  value: string;
  label: string;
  full?: string;
}

const MAX_MB = 25;

/** Where I filed last time — restored so repeat filing is one click. */
const LAST_KEY = "optima.filing.defaults";

export default function UploadForm({
  departments,
  defaultDepartmentId,
  types,
  products,
  defaultYear,
  currentUserName,
  canSetAccess,
}: {
  departments: Array<{ id: string; name: string }>;
  defaultDepartmentId: string;
  types: Opt[];
  products: Opt[];
  defaultYear: number;
  currentUserName: string;
  /** Access level is an admin control — hidden from normal staff uploads. */
  canSetAccess: boolean;
}) {
  const router = useRouter();
  const { push } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    title: "",
    description: "",
    documentType: "",
    product: "",
    departmentId: defaultDepartmentId,
    filingYear: String(defaultYear),
    filingDate: new Date().toISOString().slice(0, 10),
    counterparty: "",
    status: "ACTIVE",
    confidentiality: "INTERNAL",
    accessLevel: "VIEW_DOWNLOAD",
    folderId: "",
    tags: "",
  });
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);

  // Folder picker — options follow the selected department.
  const [folders, setFolders] = useState<Array<{ id: string; path: string }>>([]);
  const [newFolder, setNewFolder] = useState("");
  const [newParentId, setNewParentId] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [pickingNew, setPickingNew] = useState(false);
  const [lastFolder, setLastFolder] = useState("");

  // Set once the file is safely stored — renders the optional sign step.
  const [uploaded, setUploaded] = useState<{ id: string; reference?: string; redirect: string } | null>(null);

  // Restore the previous filing destination after hydration (localStorage is
  // unavailable during SSR, so this cannot live in the initial state).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(LAST_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { departmentId?: string; folderId?: string };
      if (saved.departmentId && departments.some((d) => d.id === saved.departmentId)) {
        setForm((f) => ({ ...f, departmentId: saved.departmentId! }));
      }
      if (saved.folderId) setLastFolder(saved.folderId);
    } catch {
      /* ignore corrupt storage */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!form.departmentId) {
      setFolders([]);
      return;
    }
    fetch(`/api/folders?departmentId=${encodeURIComponent(form.departmentId)}`)
      .then((r) => (r.ok ? r.json() : { options: [] }))
      .then((d) => {
        if (cancelled) return;
        const opts = (d.options ?? []) as Array<{ id: string; path: string }>;
        setFolders(opts);
        // Preselect last time's folder when it still exists; otherwise drop a
        // selection that no longer exists after a department switch.
        setForm((f) => {
          if (f.departmentId !== form.departmentId) return f;
          if (!f.folderId && lastFolder && opts.some((o) => o.id === lastFolder)) {
            return { ...f, folderId: lastFolder };
          }
          return f.folderId && !opts.some((o) => o.id === f.folderId)
            ? { ...f, folderId: "" }
            : f;
        });
      })
      .catch(() => { if (!cancelled) setFolders([]); });
    return () => { cancelled = true; };
  }, [form.departmentId, lastFolder]);

  async function createFolderFromForm() {
    const name = newFolder.trim();
    if (!name || !form.departmentId) return;
    setCreatingFolder(true);
    setError(null);
    try {
      const res = await fetch("/api/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          departmentId: form.departmentId,
          parentId: newParentId || null,
          name,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to create the folder.");
      // Re-load the picker so nested paths ("Parent / Child") render correctly.
      try {
        const refreshed = await fetch(
          `/api/folders?departmentId=${encodeURIComponent(form.departmentId)}`,
        );
        if (refreshed.ok) {
          const opts = ((await refreshed.json()).options ?? []) as Array<{ id: string; path: string }>;
          setFolders(opts);
        }
      } catch {
        /* picker refresh is best-effort — the folder itself was created */
      }
      set("folderId", data.folder.id);
      setNewFolder("");
      setNewParentId("");
      setPickingNew(false);
      push("success", `Folder "${name}" created`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create the folder.");
    } finally {
      setCreatingFolder(false);
    }
  }

  function set<K extends keyof typeof form>(k: K, v: string) {
    setForm((f) => ({ ...f, [k]: v }));
    // Remember where this record is being filed so the next upload starts here.
    if (k === "departmentId" || k === "folderId") {
      try {
        localStorage.setItem(
          LAST_KEY,
          JSON.stringify({
            departmentId: k === "departmentId" ? v : form.departmentId,
            folderId: k === "folderId" ? v : "",
          }),
        );
      } catch {
        /* storage unavailable — non-fatal */
      }
    }
  }

  function onFileChange(f: File | null) {
    setError(null);
    if (!f) return setFile(null);
    if (f.size > MAX_MB * 1024 * 1024) {
      setError(`That file is ${(f.size / 1048576).toFixed(1)} MB. The limit is ${MAX_MB} MB.`);
      setFile(null);
      return;
    }
    setFile(f);
    // Suggest a title from the filename when none is set.
    if (!form.title) {
      const base = f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
      set("title", base.charAt(0).toUpperCase() + base.slice(1));
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!file) return setError("Choose a file to upload.");
    if (!form.title || form.title.trim().length < 3)
      return setError("Give the document a title of at least 3 characters.");
    if (!form.documentType) return setError("Select a document type.");
    if (!form.product) return setError("Select a product.");
    if (!form.departmentId) return setError("Select a department.");

    setLoading(true);
    setProgress(15);

    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      fd.append("file", file);

      setProgress(45);

      // XHR gives us upload progress; fetch does not.
      const result = await xhrUpload("/api/documents", fd, (p) => setProgress(45 + p * 0.45));

      setProgress(100);

      if (!result.ok) {
        setError(result.error ?? "Upload failed. Please try again.");
        setLoading(false);
        setProgress(0);
        return;
      }

      push("success", `Filed as ${result.reference ?? ""}`.trim());
      // Stay on the page for the optional signature step — both actions in it
      // continue to the record.
      if (!result.id) {
        // Defensive: the API always returns an id, but never strand the user.
        router.push(result.redirect ?? "/documents");
        router.refresh();
        return;
      }
      setUploaded({
        id: result.id,
        reference: result.reference,
        redirect: result.redirect ?? "/documents",
      });
    } catch {
      setError("Upload failed. Check your connection and try again.");
      setLoading(false);
      setProgress(0);
    }
  }

  const years: number[] = [];
  const now = new Date().getFullYear();
  for (let y = now + 1; y >= 2015; y--) years.push(y);

  // The record is safely stored — offer the signature step before leaving.
  if (uploaded) {
    return (
      <AfterUpload
        documentId={uploaded.id}
        reference={uploaded.reference}
        redirect={uploaded.redirect}
      />
    );
  }

  return (
    <form onSubmit={submit} className="card space-y-5 p-5 sm:p-6" noValidate>
      {error && <Alert tone="danger">{error}</Alert>}

      {/* ------------------------------------------------------ Dropzone */}
      <div
        onClick={() => fileRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f) onFileChange(f);
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && fileRef.current?.click()}
        className={`relative cursor-pointer rounded-xl border-2 border-dashed px-6 py-9 text-center transition ${
          file
            ? "border-brand bg-brand/[0.06]"
            : "border-ink-200 bg-ink-50/60 hover:border-brand hover:bg-brand/[0.04]"
        }`}
      >
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          accept=".pdf,.jpg,.jpeg,.png,.webp,.tiff,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
          onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
        />

        {file ? (
          <div className="flex items-center gap-4 text-left">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-black text-lg text-brand">
              📄
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-black">{file.name}</p>
              <p className="mt-0.5 text-xs text-ink-400">
                {(file.size / 1048576).toFixed(2)} MB · {file.type || "unknown type"}
              </p>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setFile(null);
                if (fileRef.current) fileRef.current.value = "";
              }}
              className="btn-ghost btn-sm shrink-0"
            >
              Replace
            </button>
          </div>
        ) : (
          <>
            <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-xl bg-brand/15 text-xl">
              ⬆
            </div>
            <p className="text-sm font-bold text-black">
              Drop your file here, or <span className="text-brand-600">browse</span>
            </p>
            <p className="mt-1.5 text-xs text-ink-400">
              PDF, images, Word, Excel, PowerPoint, CSV or ZIP · up to {MAX_MB} MB
            </p>
          </>
        )}

        {loading && (
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-ink-100">
            <div
              className="h-full rounded-full bg-brand transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
      </div>

      {/* --------------------------------------------------------- Title */}
      <Field label="Document title" htmlFor="f-title" required>
        <input
          id="f-title"
          className="input"
          placeholder="e.g. PMS Waybill — 3rd July 2026"
          value={form.title}
          onChange={(e) => set("title", e.target.value)}
          required
        />
      </Field>

      {/* --------------------------------------------------- Type / product */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Document type" htmlFor="f-type" required>
          <select
            id="f-type"
            className="input cursor-pointer"
            value={form.documentType}
            onChange={(e) => set("documentType", e.target.value)}
            required
          >
            <option value="">Select type…</option>
            {types.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </Field>

        <Field label="Product" htmlFor="f-product" required>
          <select
            id="f-product"
            className="input cursor-pointer"
            value={form.product}
            onChange={(e) => set("product", e.target.value)}
            required
          >
            <option value="">Select product…</option>
            {products.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}{p.full ? ` — ${p.full}` : ""}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {/* ---------------------------------------- Department / year / date */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Department" htmlFor="f-dept" required>
          <select
            id="f-dept"
            className="input cursor-pointer"
            value={form.departmentId}
            onChange={(e) => set("departmentId", e.target.value)}
            required
          >
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </Field>

        <Field
          label="Filing year"
          htmlFor="f-year"
          required
          hint="Used by the year filter"
        >
          <select
            id="f-year"
            className="input cursor-pointer font-bold"
            value={form.filingYear}
            onChange={(e) => set("filingYear", e.target.value)}
            required
          >
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </Field>

        <Field label="Filing date" htmlFor="f-date">
          <input
            id="f-date"
            type="date"
            className="input"
            value={form.filingDate}
            onChange={(e) => set("filingDate", e.target.value)}
          />
        </Field>
      </div>

      {/* --------------------------------------------------- Folder */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Folder"
          htmlFor="f-folder"
          hint="Where this record will be filed — create folders from the Documents page too"
        >
          <select
            id="f-folder"
            className="input cursor-pointer"
            value={pickingNew ? "__new" : form.folderId}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "__new") {
                setPickingNew(true);
                setNewParentId("");
                return;
              }
              setPickingNew(false);
              setNewParentId("");
              set("folderId", v);
            }}
          >
            <option value="">Unfiled (no folder)</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.path}
              </option>
            ))}
            <option value="__new">＋ New folder…</option>
          </select>
        </Field>

        <Field
          label="Create a folder"
          htmlFor="f-newfolder"
          hint={pickingNew ? "Optionally nest it inside an existing folder" : "\u00A0"}
        >
          {pickingNew ? (
            <div className="space-y-2">
              <select
                className="input cursor-pointer"
                value={newParentId}
                onChange={(e) => setNewParentId(e.target.value)}
                aria-label="Parent folder"
              >
                <option value="">Top level (no parent folder)</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.path}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2">
                <input
                  id="f-newfolder"
                  className="input min-w-0 flex-1"
                  placeholder={newParentId ? "Sub-folder name" : "e.g. Waybills / 2026"}
                  value={newFolder}
                  maxLength={80}
                  onChange={(e) => setNewFolder(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void createFolderFromForm();
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn-dark btn-sm shrink-0"
                  disabled={creatingFolder || !newFolder.trim()}
                  onClick={() => void createFolderFromForm()}
                >
                  {creatingFolder ? "…" : "Create"}
                </button>
              </div>
            </div>
          ) : (
            <p className="pt-2 text-[12.5px] text-ink-400">
              {form.folderId
                ? `Filed into “${folders.find((f) => f.id === form.folderId)?.path ?? "folder"}”`
                : "Leave unfiled, or pick an existing folder."}
            </p>
          )}
        </Field>
      </div>

      {/* -------------------------------------------------- Counterparty */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Counterparty"
          htmlFor="f-cp"
          hint="Supplier, customer or partner on the record"
        >
          <input
            id="f-cp"
            className="input"
            placeholder="e.g. AYO GLOBAL / SHIRLEY YA"
            value={form.counterparty}
            onChange={(e) => set("counterparty", e.target.value)}
          />
        </Field>

        <Field label="Tags" htmlFor="f-tags" hint="Comma-separated, up to 15">
          <input
            id="f-tags"
            className="input"
            placeholder="waybill, july, lagos"
            value={form.tags}
            onChange={(e) => set("tags", e.target.value)}
          />
        </Field>
      </div>

      {/* -------------------------------------------- Status / secrecy */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Status" htmlFor="f-status">
          <select
            id="f-status"
            className="input cursor-pointer"
            value={form.status}
            onChange={(e) => set("status", e.target.value)}
          >
            <option value="ACTIVE">Active</option>
            <option value="PENDING_REVIEW">Pending review</option>
            <option value="ARCHIVED">Archived</option>
          </select>
        </Field>

        <Field label="Confidentiality" htmlFor="f-conf" hint="Controls how prominently it is flagged">
          <select
            id="f-conf"
            className="input cursor-pointer"
            value={form.confidentiality}
            onChange={(e) => set("confidentiality", e.target.value)}
          >
            <option value="PUBLIC">Public</option>
            <option value="INTERNAL">Internal</option>
            <option value="CONFIDENTIAL">Confidential</option>
            <option value="RESTRICTED">Restricted</option>
          </select>
        </Field>
      </div>

      {/* ------------------------------------------- Access level (view/download) */}
      {/* Admin control — normal staff uploads default to view & download. */}
      {canSetAccess && (
      <fieldset>
        <legend className="label">
          Access level<span className="ml-1 text-brand">*</span>
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            {
              value: "VIEW_ONLY",
              icon: "👁",
              title: "View only",
              desc: "Recipients can open the record in the browser but cannot download the file.",
              active: "border-amber-500 bg-amber-50 ring-2 ring-amber-500/30",
              idle: "border-ink-200 bg-white hover:border-amber-400 hover:bg-amber-50/50",
            },
            {
              value: "VIEW_DOWNLOAD",
              icon: "⬇",
              title: "View & download",
              desc: "Recipients can open the record and download the original file.",
              active: "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500/30",
              idle: "border-ink-200 bg-white hover:border-emerald-400 hover:bg-emerald-50/50",
            },
          ].map((opt) => {
            const selected = form.accessLevel === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => set("accessLevel", opt.value)}
                className={`rounded-xl border p-4 text-left transition ${selected ? opt.active : opt.idle}`}
              >
                <span className="flex items-center gap-2">
                  <span
                    className={`grid h-7 w-7 place-items-center rounded-full text-[12px] ${
                      selected
                        ? opt.value === "VIEW_ONLY"
                          ? "bg-amber-500 text-black"
                          : "bg-emerald-500 text-white"
                        : "bg-ink-100 text-ink-500"
                    }`}
                  >
                    {opt.icon}
                  </span>
                  <span className="text-sm font-bold text-black">{opt.title}</span>
                  <span
                    className={`ml-auto grid h-4 w-4 place-items-center rounded-full border-2 ${
                      selected ? "border-current text-current" : "border-ink-300"
                    }`}
                    style={selected ? { color: opt.value === "VIEW_ONLY" ? "#d97706" : "#059669" } : undefined}
                  >
                    {selected && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                  </span>
                </span>
                <span className="mt-1.5 block text-xs leading-relaxed text-ink-500">{opt.desc}</span>
              </button>
            );
          })}
        </div>
        <p className="hint">
          View-only records can still be opened by their uploader and by Department Admins and above.
        </p>
      </fieldset>
      )}

      <Field label="Description" htmlFor="f-desc">
        <textarea
          id="f-desc"
          className="input min-h-[92px] resize-y"
          placeholder="Optional context — what this record covers, related references…"
          value={form.description}
          onChange={(e) => set("description", e.target.value)}
          maxLength={2000}
        />
      </Field>

      <div className="flex flex-col gap-3 border-t border-ink-100 pt-5 sm:flex-row-reverse">
        <Button type="submit" variant="primary" className="flex-1 py-3 text-[15px]" disabled={loading}>
          {loading ? `Uploading… ${progress}%` : "File document"}
        </Button>
        <Button type="button" variant="ghost" className="py-3" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>

      <p className="text-center text-[12px] text-ink-400">
        Filing as <strong className="text-ink-600">{currentUserName}</strong> — recorded in the
        audit log.
      </p>
    </form>
  );
}

/** Upload with progress reporting. */
function xhrUpload(
  url: string,
  formData: FormData,
  onProgress: (pct: number) => void,
): Promise<{ ok: boolean; error?: string; redirect?: string; reference?: string; id?: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress((e.loaded / e.total) * 100);
    };
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve({
            ok: true,
            redirect: data.redirect,
            reference: data.document?.reference,
            id: data.document?.id,
          });
        } else {
          resolve({ ok: false, error: data.error ?? "Upload failed." });
        }
      } catch {
        resolve({ ok: false, error: "Unexpected server response." });
      }
    };
    xhr.onerror = () => reject(new Error("network"));
    xhr.send(formData);
  });
}

/**
 * Post-upload step — the record is already stored; offer the digital
 * signature right here (draw/stylus or a reused saved signature) or skip.
 * Either way the user lands on the new record.
 */
function AfterUpload({
  documentId,
  reference,
  redirect,
}: {
  documentId: string;
  reference?: string;
  redirect: string;
}) {
  const router = useRouter();
  const { push } = useToast();
  const [value, setValue] = useState<string | null>(null);
  const [source, setSource] = useState<"DRAWN" | "UPLOADED">("DRAWN");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reuse the signature saved on the account so repeat filing is one click.
  useEffect(() => {
    fetch("/api/signatures/me")
      .then((r) => (r.ok ? r.json() : { signature: null }))
      .then((d) => {
        if (d.signature?.image) {
          setValue(d.signature.image);
          setSource(d.signature.source ?? "DRAWN");
        }
      })
      .catch(() => {});
  }, []);

  async function sign() {
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${documentId}/sign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: value, source, save: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to record your signature.");
      push("success", "Signature recorded on this document");
      router.push(redirect);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to record your signature.");
      setBusy(false);
    }
  }

  return (
    <div className="card space-y-5 p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-100 text-xl">
          ✅
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-bold text-black">
            Filed{reference ? ` as ${reference}` : ""} — add your signature?
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            Signing is optional. You can sign now, or later from the document page.
          </p>
        </div>
      </div>

      <SignaturePad
        value={value}
        onChange={setValue}
        onModeChange={(m) => setSource(m === "upload" ? "UPLOADED" : "DRAWN")}
        height={170}
        disabled={busy}
      />

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="flex flex-col gap-3 border-t border-ink-100 pt-5 sm:flex-row-reverse">
        <Button
          type="button"
          variant="primary"
          className="flex-1 py-3 text-[15px]"
          disabled={!value || busy}
          onClick={() => void sign()}
        >
          {busy ? "Recording…" : "✍ Sign & open record"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="py-3"
          disabled={busy}
          onClick={() => {
            router.push(redirect);
            router.refresh();
          }}
        >
          Skip for now — open record
        </Button>
      </div>

      <p className="text-center text-[12px] leading-relaxed text-ink-400">
        Your signature is stored with your name, role, the exact time and your IP
        address — it cannot be edited afterwards.
      </p>
    </div>
  );
}
