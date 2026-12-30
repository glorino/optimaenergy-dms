"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";

// ---------------------------------------------------------------------------
// Topbar bell: shows the unread count, drops down to the latest messages and
// always offers a "View all" link to /notifications.
// ---------------------------------------------------------------------------

interface BellItem {
  id: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
  sender_name: string | null;
  departments: string | null;
}

function ago(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

export default function BellMenu({ unread }: { unread: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<BellItem[] | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Fetch the latest few messages the first time the bell opens.
  useEffect(() => {
    if (!open || items !== null) return;
    let alive = true;
    fetch("/api/notifications?limit=6")
      .then((r) => r.json())
      .then((d) => alive && setItems(Array.isArray(d.items) ? d.items : []))
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, [open, items]);

  // Close when clicking outside.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function openItem(item: BellItem) {
    if (!item.read_at) {
      await fetch(`/api/notifications/${item.id}`, { method: "POST" }).catch(() => {});
    }
    setOpen(false);
    router.push("/notifications");
    router.refresh();
  }

  async function markAll(e: React.MouseEvent) {
    e.stopPropagation();
    await fetch("/api/notifications/read-all", { method: "POST" }).catch(() => {});
    setItems((prev) =>
      prev?.map((i) => ({ ...i, read_at: i.read_at ?? new Date().toISOString() })) ?? prev,
    );
    router.refresh();
  }

  const badge = unread > 0 ? (unread > 9 ? "9+" : String(unread)) : null;

  return (
    <div ref={wrapRef} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
        aria-expanded={open}
        className={`relative grid h-9 w-9 place-items-center rounded-full text-[15px] transition ${
          open ? "bg-brand text-black" : "bg-ink-50 text-ink-500 hover:bg-brand/20 hover:text-black"
        }`}
      >
        🔔
        <AnimatePresence>
          {badge && (
            <motion.span
              key="badge"
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0, opacity: 0 }}
              className="absolute -right-1 -top-1 grid min-w-[18px] place-items-center rounded-full bg-red-500 px-1 py-0.5 text-[10px] font-extrabold leading-none text-white ring-2 ring-white"
            >
              {badge}
            </motion.span>
          )}
        </AnimatePresence>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            key="panel"
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="absolute right-0 top-12 z-50 w-[min(92vw,360px)] overflow-hidden rounded-xl border border-ink-100 bg-white shadow-pop"
          >
            <div className="flex items-center justify-between border-b border-ink-100 bg-ink-50/70 px-4 py-3">
              <p className="text-[13px] font-extrabold text-black">
                Notifications
                {unread > 0 && (
                  <span className="ml-2 rounded-full bg-brand px-2 py-0.5 text-[11px] font-bold text-black">
                    {unread} new
                  </span>
                )}
              </p>
              {unread > 0 && (
                <button
                  onClick={markAll}
                  className="text-[12px] font-semibold text-brand-700 hover:underline"
                >
                  Mark all read
                </button>
              )}
            </div>

            <div className="max-h-[320px] overflow-y-auto">
              {items === null ? (
                <p className="px-4 py-6 text-center text-[13px] text-ink-400">Loading…</p>
              ) : items.length === 0 ? (
                <p className="px-4 py-6 text-center text-[13px] text-ink-400">
                  No notifications yet.
                </p>
              ) : (
                <ul className="divide-y divide-ink-100">
                  {items.map((n) => {
                    const isUnread = !n.read_at;
                    return (
                      <li key={n.id}>
                        <button
                          onClick={() => openItem(n)}
                          className={`flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-brand/[0.06] ${
                            isUnread ? "bg-brand/[0.04]" : ""
                          }`}
                        >
                          <span
                            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                              isUnread ? "bg-brand" : "bg-ink-200"
                            }`}
                            aria-hidden
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-2">
                              <span className="truncate text-[13px] font-bold text-black">
                                {n.title}
                              </span>
                              <span className="shrink-0 text-[11px] text-ink-400">
                                {ago(n.created_at)}
                              </span>
                            </span>
                            <span className="mt-0.5 block truncate text-[12.5px] text-ink-500">
                              {n.body}
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] text-ink-400">
                              {n.departments ?? "All departments"}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="block border-t border-ink-100 bg-ink-50/60 px-4 py-3 text-center text-[13px] font-bold text-brand-700 transition hover:bg-brand/10"
            >
              View all notifications →
            </Link>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
