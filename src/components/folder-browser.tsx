"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import type { FolderTree, FolderNode } from "@/lib/folders";
import { DOC_DRAG_TYPE } from "@/components/draggable-row";
import { useToast } from "@/components/toast";

// ---------------------------------------------------------------------------
// Folder tree panel — browse, create, rename and delete folders/sub-folders.
//
//   • every signed-in user gets the "New folder" control (all levels)
//   • rename/delete only render for the creator or an administrator
//   • selecting a folder rewrites ?folder= so the list shows its contents
//     (sub-folders included — see descendantFolderIds in lib/documents.ts)
//   • document rows can be dragged onto any folder to re-file them (all roles)
// ---------------------------------------------------------------------------

type Props = {
  trees: FolderTree[];
  currentFolder: string | null;
  unfiled: boolean;
  /** Where the "New folder" button should file the folder. */
  defaultDepartmentId?: string | null;
};

const FolderGlyph = ({ open = false, className = "" }: { open?: boolean; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden className={`h-4 w-4 shrink-0 ${className}`}>
    <path
      d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h9A1.5 1.5 0 0 1 21 10v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V7.5Z"
      fill={open ? "#FF9C08" : "currentColor"}
      fillOpacity={open ? 0.22 : 0.14}
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
    {open && (
      <path d="M3 11h18" stroke="#FF9C08" strokeWidth="1.4" strokeLinecap="round" />
    )}
  </svg>
);

const Chevron = ({ open }: { open: boolean }) => (
  <svg
    viewBox="0 0 20 20"
    aria-hidden
    className={`h-3.5 w-3.5 shrink-0 text-ink-400 transition-transform duration-200 ${open ? "rotate-90" : ""}`}
  >
    <path d="M7.5 4.5 13 10l-5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export default function FolderBrowser({ trees, currentFolder, unfiled, defaultDepartmentId }: Props) {
  const router = useRouter();
  const { push } = useToast();
  const reduce = useReducedMotion();

  const firstDept = trees[0]?.departmentId ?? defaultDepartmentId ?? null;

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [creating, setCreating] = useState<{ deptId: string; parentId: string | null } | null>(null);
  const [draftName, setDraftName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Folder id (or `unfiled:<dept>`) currently highlighted as a drop target. */
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const toggle = (id: string) => setCollapsed((c) => ({ ...c, [id]: !c[id] }));

  // ---------------------------------------------------------- Drag & drop
  const isDocDrag = (e: React.DragEvent) =>
    Array.from(e.dataTransfer.types).includes(DOC_DRAG_TYPE);

  /** Move a dragged document into a folder (null = Unfiled). All roles may. */
  const moveTo = async (docId: string, folderId: string | null, label: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${docId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to move the document.");
      push("success", folderId ? `Re-filed into “${label}”` : "Moved to Unfiled");
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to move the document.";
      setError(msg);
      push("error", msg);
    } finally {
      setBusy(false);
      setDropTarget(null);
    }
  };

  const dropProps = (key: string, folderId: string | null, label: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!isDocDrag(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setDropTarget(key);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      setDropTarget((t) => (t === key ? null : t));
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const docId = e.dataTransfer.getData(DOC_DRAG_TYPE);
      setDropTarget(null);
      if (docId) void moveTo(docId, folderId, label);
    },
  });

  const go = (folderId: string | null) => {
    const params = new URLSearchParams(window.location.search);
    if (folderId) params.set("folder", folderId);
    else params.delete("folder");
    params.delete("page");
    router.push(`/documents?${params.toString()}`);
  };

  const startCreate = (deptId: string, parentId: string | null) => {
    setCreating({ deptId, parentId });
    setEditName("");
    setDraftName("");
    setError(null);
  };

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creating || !draftName.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          departmentId: creating.deptId,
          parentId: creating.parentId,
          name: draftName.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to create the folder.");
      setCreating(null);
      setDraftName("");
      if (creating.parentId) setCollapsed((c) => ({ ...c, [creating.parentId as string]: false }));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create the folder.");
    } finally {
      setBusy(false);
    }
  };

  const startRename = (node: FolderNode) => {
    setEditingId(node.id);
    setEditName(node.name);
    setError(null);
  };

  const submitRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId || !editName.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/folders/${editingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to rename the folder.");
      setEditingId(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to rename the folder.");
    } finally {
      setBusy(false);
    }
  };

  const removeFolder = async (node: FolderNode) => {
    const ok = window.confirm(
      `Delete "${node.name}"?` +
        (node.total > 0
          ? ` Its ${node.total} document(s) will move to Unfiled — nothing is deleted.`
          : ""),
    );
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/folders/${node.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to delete the folder.");
      if (currentFolder === node.id) go(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete the folder.");
    } finally {
      setBusy(false);
    }
  };

  const renderCreate = (deptId: string, parentId: string | null) => (
    <form
      onSubmit={submitCreate}
      className={`flex items-center gap-1.5 rounded-lg bg-brand-50/60 p-1.5 ring-1 ring-brand-200 ${
        parentId ? "ml-5" : ""
      }`}
    >
      <input
        autoFocus
        value={draftName}
        onChange={(e) => setDraftName(e.target.value)}
        placeholder={parentId ? "Sub-folder name" : "Folder name"}
        maxLength={80}
        className="input h-8 min-w-0 flex-1 !py-1 text-[13px]"
        aria-label="Folder name"
      />
      <button type="submit" disabled={busy || !draftName.trim()} className="btn btn-primary btn-sm !h-8">
        {busy ? "…" : "Add"}
      </button>
      <button
        type="button"
        onClick={() => { setCreating(null); setError(null); }}
        className="btn btn-ghost btn-sm !h-8 !px-2"
        aria-label="Cancel"
      >
        ✕
      </button>
    </form>
  );

  const renderNode = (node: FolderNode, depth: number): React.ReactNode => {
    const active = currentFolder === node.id;
    const hasKids = node.children.length > 0;
    const open = !collapsed[node.id];
    const renaming = editingId === node.id;

    return (
      <li key={node.id}>
        <div
          {...dropProps(node.id, node.id, node.name)}
          className={`group relative flex items-center gap-1 rounded-lg pr-1 transition-colors ${
            dropTarget === node.id
              ? "bg-brand-50 ring-2 ring-brand-400"
              : active
                ? "bg-brand-50 ring-1 ring-brand-200"
                : "hover:bg-ink-50"
          }`}
          style={{ paddingLeft: 4 + depth * 14 }}
        >
          {hasKids ? (
            <button
              type="button"
              onClick={() => toggle(node.id)}
              className="flex h-7 w-5 shrink-0 items-center justify-center"
              aria-label={open ? `Collapse ${node.name}` : `Expand ${node.name}`}
              aria-expanded={open}
            >
              <Chevron open={open} />
            </button>
          ) : (
            <span className="h-7 w-5 shrink-0" />
          )}

          <button
            type="button"
            onClick={() => go(node.id)}
            className={`flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left text-[13px] ${
              active ? "font-semibold text-black" : "text-ink-600 hover:text-black"
            }`}
          >
            <FolderGlyph open={active} className={active ? "text-brand-500" : "text-ink-400"} />
            <span className="truncate">{node.name}</span>
          </button>

          <span
            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
              node.total ? "bg-ink-100 text-ink-500" : "text-ink-300"
            }`}
            title={`${node.total} document(s)`}
          >
            {node.total}
          </span>

          {node.managed && !renaming && (
            <span className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
              <button
                type="button"
                onClick={() => startCreate(node.departmentId, node.id)}
                className="rounded p-1 text-ink-400 hover:bg-white hover:text-black"
                title="New sub-folder"
                aria-label={`New sub-folder inside ${node.name}`}
              >
                <svg viewBox="0 0 20 20" className="h-3.5 w-3.5"><path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
              </button>
              <button
                type="button"
                onClick={() => startRename(node)}
                className="rounded p-1 text-ink-400 hover:bg-white hover:text-black"
                title="Rename"
                aria-label={`Rename ${node.name}`}
              >
                <svg viewBox="0 0 20 20" className="h-3.5 w-3.5"><path d="M4 13.5 13 4.5l2.5 2.5L6.5 16H4v-2.5Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
              </button>
              <button
                type="button"
                onClick={() => removeFolder(node)}
                className="rounded p-1 text-ink-400 hover:bg-red-50 hover:text-red-600"
                title="Delete"
                aria-label={`Delete ${node.name}`}
              >
                <svg viewBox="0 0 20 20" className="h-3.5 w-3.5"><path d="M5 6h10M8 6V4.5h4V6m-6 .5.7 9h6.6l.7-9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
            </span>
          )}
        </div>

        {renaming && (
          <form onSubmit={submitRename} className="my-1 flex items-center gap-1.5 rounded-lg bg-brand-50/60 p-1.5 ring-1 ring-brand-200" style={{ marginLeft: 12 + depth * 14 }}>
            <input
              autoFocus
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              maxLength={80}
              className="input h-8 min-w-0 flex-1 !py-1 text-[13px]"
              aria-label="New folder name"
            />
            <button type="submit" disabled={busy || !editName.trim()} className="btn btn-primary btn-sm !h-8">
              {busy ? "…" : "Save"}
            </button>
            <button type="button" onClick={() => setEditingId(null)} className="btn btn-ghost btn-sm !h-8 !px-2" aria-label="Cancel">✕</button>
          </form>
        )}

        {creating?.parentId === node.id && (
          <div className="my-1">{renderCreate(node.departmentId, node.id)}</div>
        )}

        {hasKids && open && (
          <ul className="space-y-0.5">
            {node.children.map((c) => renderNode(c, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  const totalDocs = useMemo(
    () => trees.reduce((sum, t) => sum + t.roots.reduce((s, r) => s + r.total, 0) + t.unfiled, 0),
    [trees],
  );

  if (!trees.length) {
    return (
      <div className="rounded-xl border border-ink-100 bg-white p-4 text-[13px] text-ink-500">
        No departments are visible to your account yet.
      </div>
    );
  }

  return (
    <nav aria-label="Folders" className="rounded-xl border border-ink-100 bg-white p-2 shadow-card">
      <div className="flex items-center justify-between gap-2 px-2 pb-1.5 pt-1">
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-ink-400">Folders</h2>
        <span className="text-[11px] tabular-nums text-ink-300">{totalDocs} docs</span>
      </div>
      <p className="px-2 pb-1 text-[10.5px] leading-snug text-ink-300">
        Drag a record onto a folder to re-file it.
      </p>

      {/* Whole library */}
      <button
        type="button"
        onClick={() => go(null)}
        className={`mb-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-[13px] transition ${
          !currentFolder && !unfiled ? "bg-black font-semibold text-white" : "text-ink-600 hover:bg-ink-50"
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden>
          <path d="M4 6.5A1.5 1.5 0 0 1 5.5 5h4l2 2.5h7A1.5 1.5 0 0 1 20 9v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18V6.5Z" fill="currentColor" fillOpacity=".18" stroke="currentColor" strokeWidth="1.4" />
        </svg>
        <span className="flex-1 text-left">All documents</span>
      </button>

      <AnimatePresence initial={false}>
        {error && (
          <motion.p
            initial={reduce ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="mb-1 rounded-lg bg-red-50 px-2 py-1.5 text-[12px] text-red-600"
            role="alert"
          >
            {error}
          </motion.p>
        )}
      </AnimatePresence>

      <div className="max-h-[52vh] space-y-3 overflow-y-auto pr-0.5 lg:max-h-[58vh]">
        {trees.map((tree) => {
          const deptOpen = !collapsed[`dept:${tree.departmentId}`];
          return (
            <section key={tree.departmentId}>
              <div className="flex items-center gap-1 px-1">
                <button
                  type="button"
                  onClick={() => setCollapsed((c) => ({ ...c, [`dept:${tree.departmentId}`]: !deptOpen }))}
                  className="flex min-w-0 flex-1 items-center gap-1 py-1 text-left"
                  aria-expanded={deptOpen}
                >
                  <Chevron open={deptOpen} />
                  <span className="truncate text-[11px] font-bold uppercase tracking-wide text-ink-400">
                    {tree.departmentName}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => startCreate(tree.departmentId, null)}
                  className="rounded p-1 text-ink-400 transition hover:bg-brand-50 hover:text-brand-600"
                  title={`New folder in ${tree.departmentName}`}
                  aria-label={`New folder in ${tree.departmentName}`}
                >
                  <svg viewBox="0 0 20 20" className="h-4 w-4">
                    <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h3l1.5 2H15a1.5 1.5 0 0 1 1.5 1.5V15A1.5 1.5 0 0 1 15 16.5H4.5A1.5 1.5 0 0 1 3 15V6.5Z" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeWidth="1.3" />
                    <path d="M10 9v5M7.5 11.5h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              </div>

              {creating?.deptId === tree.departmentId && creating.parentId === null && (
                <div className="mb-1">{renderCreate(tree.departmentId, null)}</div>
              )}

              {deptOpen && (
                <ul className="space-y-0.5">
                  {tree.roots.map((n) => renderNode(n, 0))}
                  <li>
                    <button
                      type="button"
                      {...dropProps(`unfiled:${tree.departmentId}`, null, "Unfiled")}
                      onClick={() => { const p = new URLSearchParams(window.location.search); p.set("unfiled", "1"); p.delete("folder"); p.delete("page"); router.push(`/documents?${p.toString()}`); }}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] transition ${
                        dropTarget === `unfiled:${tree.departmentId}`
                          ? "bg-brand-50 font-semibold text-black ring-2 ring-brand-400"
                          : unfiled
                            ? "bg-brand-50 font-semibold text-black ring-1 ring-brand-200"
                            : "text-ink-500 hover:bg-ink-50"
                      }`}
                      style={{ paddingLeft: 18 }}
                    >
                      <span className="truncate flex-1 text-left">Unfiled</span>
                      <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${tree.unfiled ? "bg-ink-100 text-ink-500" : "text-ink-300"}`}>
                        {tree.unfiled}
                      </span>
                    </button>
                  </li>
                </ul>
              )}
            </section>
          );
        })}
      </div>

      {!creating && (
        <button
          type="button"
          onClick={() => startCreate(firstDept, null)}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-ink-200 px-2 py-2 text-[12.5px] font-semibold text-ink-500 transition hover:border-brand-400 hover:bg-brand-50 hover:text-brand-600"
        >
          <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden><path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          New folder
        </button>
      )}
    </nav>
  );
}
