"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, Suspense } from "react";
import type { SessionUser } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/brand";
import BellMenu from "@/components/bell";

function TopbarInner({ user, unread }: { user: SessionUser; unread: number }) {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      const current = params.get("q") ?? "";
      if (q === current) return;
      const next = new URLSearchParams(params.toString());
      if (q) next.set("q", q);
      else next.delete("q");
      router.replace(`/documents?${next.toString()}`);
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <header className="sticky top-0 z-30 border-b border-ink-100 bg-white/85 backdrop-blur-md no-print">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-3 px-4 sm:px-6 lg:px-8">
        {/* Mobile spacer for the nav toggle */}
        <div className="w-10 lg:hidden" />

        <form
          onSubmit={(e) => e.preventDefault()}
          className="relative hidden max-w-md flex-1 sm:block"
        >
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-300">
            🔍
          </span>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search documents, references, counterparties…"
            aria-label="Search documents"
            className="input pl-10 pr-16"
          />
          <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-ink-200 bg-ink-50 px-1.5 py-0.5 text-[10px] font-semibold text-ink-400 md:block">
            ⌘K
          </kbd>
        </form>

        <div className="ml-auto flex items-center gap-3">
          <BellMenu unread={unread} />
          <span className="hidden rounded-full bg-brand/15 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-brand-700 ring-1 ring-inset ring-brand/30 md:inline">
            {user.departmentName ?? "All departments"}
          </span>
          <span className="hidden text-right sm:block">
            <span className="block text-[13px] font-bold leading-tight text-black">
              {user.name}
            </span>
            <span className="block text-[11px] text-ink-400">
              {ROLE_LABELS[user.role]}
            </span>
          </span>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-black text-[13px] font-extrabold text-brand">
            {user.name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase()}
          </span>
        </div>
      </div>
    </header>
  );
}

export default function Topbar(props: { user: SessionUser; unread: number }) {
  return (
    <Suspense fallback={<div className="h-16 border-b border-ink-100 bg-white" />}>
      <TopbarInner {...props} />
    </Suspense>
  );
}
