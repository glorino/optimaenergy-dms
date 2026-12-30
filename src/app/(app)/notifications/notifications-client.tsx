"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import type { NotificationItem } from "@/lib/notifications";
import { Card, Badge, Button, Field, Alert } from "@/components/ui";
import { useToast } from "@/components/toast";

function when(iso: string): string {
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs > 1 ? "s" : ""} ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days} day${days > 1 ? "s" : ""} ago`;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export default function NotificationsClient({
  items,
  canSend,
  departments,
  pinnedDept,
}: {
  items: NotificationItem[];
  canSend: boolean;
  departments: Array<{ id: string; name: string }>;
  pinnedDept: { id: string; name: string } | null;
}) {
  const router = useRouter();
  const toast = useToast();

  // ---- compose state ----
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [all, setAll] = useState(true); // broadcast to every department
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());

  const unread = items.filter((n) => !n.read_at && !readIds.has(n.id)).length;

  function toggleDept(id: string) {
    setAll(false);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function send() {
    setError(null);
    if (!title.trim() || body.trim().length < 3) {
      setError("Add a title and a message before sending.");
      return;
    }
    if (!all && selected.size === 0) {
      setError("Pick at least one department, or choose All departments.");
      return;
    }
    setSending(true);
    try {
      const res = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          body: body.trim(),
          departmentIds: all ? [] : [...selected],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Unable to send the notification.");
        setSending(false);
        return;
      }
      toast.push("success", data.message ?? "Notification sent.");
      setTitle("");
      setBody("");
      setSending(false);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
      setSending(false);
    }
  }

  async function markRead(id: string) {
    setReadIds((prev) => new Set(prev).add(id));
    await fetch(`/api/notifications/${id}`, { method: "POST" });
    router.refresh();
  }

  async function markAll() {
    const res = await fetch("/api/notifications/read-all", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setReadIds(new Set(items.map((n) => n.id)));
    toast.push("success", `${data.changed ?? items.length} notification(s) marked as read.`);
    router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      {/* ---------------------------------------------------------- feed */}
      <div>
        <div className="mb-4 flex items-center justify-between">
          <p className="text-[13px] text-ink-500">
            <span className="font-bold text-black">{items.length}</span> message
            {items.length === 1 ? "" : "s"} ·{" "}
            <span className="font-bold text-brand-700">{unread}</span> unread
          </p>
          {unread > 0 && (
            <button onClick={markAll} className="btn-ghost btn-sm">
              ✓ Mark all as read
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <Card padded={false} className="px-6 py-12 text-center">
            <p className="text-4xl">🔔</p>
            <p className="mt-3 text-sm font-bold text-black">No notifications yet</p>
            <p className="mt-1 text-[13px] text-ink-500">
              Messages sent to your department will appear here.
            </p>
          </Card>
        ) : (
          <ul className="space-y-3">
            {items.map((n, i) => {
              const isUnread = !n.read_at && !readIds.has(n.id);
              return (
                <motion.li
                  key={n.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i * 0.04, 0.3), duration: 0.35 }}
                >
                  <Card
                    padded={false}
                    className={`px-5 py-4 transition ${
                      isUnread
                        ? "border-l-4 border-brand bg-brand/[0.05]"
                        : "bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-black">{n.title}</p>
                        <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-600">
                          {n.body}
                        </p>
                        <p className="mt-2 text-[11.5px] text-ink-400">
                          {n.sender_name ?? "Optima Energy Resources"} ·{" "}
                          {n.departments ?? "All departments"} · {when(n.created_at)}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-2">
                        {isUnread && <Badge tone="warning">New</Badge>}
                        {isUnread && (
                          <button
                            onClick={() => markRead(n.id)}
                            className="text-[12px] font-semibold text-brand-700 hover:underline"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    </div>
                  </Card>
                </motion.li>
              );
            })}
          </ul>
        )}
      </div>

      {/* -------------------------------------------------------- compose */}
      {canSend && (
        <div className="lg:sticky lg:top-24 lg:self-start">
          <Card padded={false} className="px-5 py-5">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-ink-400">
              Send a notification
            </h2>

            {error && (
              <div className="mt-3">
                <Alert tone="danger">{error}</Alert>
              </div>
            )}

            <div className="mt-4 space-y-3">
              <Field label="Title" htmlFor="n-title">
                <input
                  id="n-title"
                  className="input"
                  maxLength={120}
                  placeholder="e.g. Monthly stock report due Friday"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </Field>

              <Field label="Message" htmlFor="n-body">
                <textarea
                  id="n-body"
                  className="input min-h-[120px] resize-y py-2.5"
                  maxLength={2000}
                  placeholder="Write the message your colleagues will see in the bell…"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                />
              </Field>

              {pinnedDept ? (
                <p className="rounded-lg bg-ink-50 px-3 py-2 text-[12.5px] text-ink-500">
                  Goes to <span className="font-bold text-black">{pinnedDept.name}</span> — Department
                  Admins always write to their own department.
                </p>
              ) : (
                <div>
                  <p className="mb-2 text-[12px] font-bold uppercase tracking-wider text-ink-400">
                    Send to
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAll(true);
                        setSelected(new Set());
                      }}
                      className={`rounded-full px-3 py-1.5 text-[12px] font-bold transition ${
                        all
                          ? "bg-black text-brand ring-2 ring-brand"
                          : "bg-ink-50 text-ink-500 ring-1 ring-ink-200 hover:bg-ink-100"
                      }`}
                    >
                      🌐 All departments
                    </button>
                    {departments.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => toggleDept(d.id)}
                        className={`rounded-full px-3 py-1.5 text-[12px] font-bold transition ${
                          selected.has(d.id)
                            ? "bg-brand text-black ring-2 ring-black/20"
                            : "bg-ink-50 text-ink-500 ring-1 ring-ink-200 hover:bg-ink-100"
                        }`}
                      >
                        {d.name}
                      </button>
                    ))}
                  </div>
                  {!all && (
                    <p className="mt-2 text-[11.5px] text-ink-400">
                      {selected.size} department{selected.size === 1 ? "" : "s"} selected
                    </p>
                  )}
                </div>
              )}
            </div>

            <Button
              variant="primary"
              className="mt-4 w-full py-2.5"
              disabled={sending || !title.trim() || body.trim().length < 3}
              onClick={send}
            >
              {sending ? "Sending…" : "🔔 Send notification"}
            </Button>
          </Card>
        </div>
      )}
    </div>
  );
}
