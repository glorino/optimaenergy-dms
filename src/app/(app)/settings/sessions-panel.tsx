"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { useToast } from "@/components/toast";

interface S {
  id: string;
  ip: string;
  device: string;
  lastSeen: string;
  current: boolean;
}

export default function SessionsPanel({ sessions }: { sessions: S[] }) {
  const router = useRouter();
  const { push } = useToast();
  const [busy, setBusy] = useState(false);

  async function signOutAll() {
    if (!confirm("Sign out of all devices? You will need to sign in again.")) return;
    setBusy(true);
    try {
      const res = await fetch("/api/auth/password", { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        push("error", data.error ?? "Unable to sign out.");
        return;
      }
      window.location.href = data.redirect ?? "/login";
    } catch {
      push("error", "Network error.");
      setBusy(false);
    }
  }

  return (
    <div className="card p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-base font-bold text-black">Active sessions</h2>
        <span className="badge bg-ink-100 text-ink-600 ring-ink-500/20">
          {sessions.length}
        </span>
      </div>

      <ul className="space-y-3">
        {sessions.map((s) => (
          <li key={s.id} className="rounded-lg border border-ink-100 p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 break-words text-[13px] font-semibold text-black">{s.device}</p>
              <span className="shrink-0 text-[11px] font-bold text-brand">live</span>
            </div>
            <p className="mt-1 text-[11px] text-ink-400">
              {s.ip} · seen {new Date(s.lastSeen).toLocaleString("en-GB")}
            </p>
          </li>
        ))}
        {!sessions.length && (
          <li className="text-[13px] text-ink-400">No other active sessions.</li>
        )}
      </ul>

      <Button
        variant="ghost"
        className="mt-4 w-full py-2.5 text-red-600 hover:border-red-300 hover:bg-red-50"
        onClick={signOutAll}
        disabled={busy}
      >
        {busy ? "Signing out…" : "Sign out of all devices"}
      </Button>
    </div>
  );
}
