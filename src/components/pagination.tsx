"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

export default function Pagination({
  page,
  pageCount,
  total,
}: {
  page: number;
  pageCount: number;
  total: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  if (pageCount <= 1) return null;

  function go(p: number) {
    const next = new URLSearchParams(params.toString());
    if (p <= 1) next.delete("page");
    else next.set("page", String(p));
    router.replace(`${pathname}?${next.toString()}`);
  }

  const windowed = buildWindow(page, pageCount);

  return (
    <nav className="mt-6 flex flex-col items-center justify-between gap-3 sm:flex-row">
      <p className="text-[13px] text-ink-500">
        Showing page <span className="font-bold text-black">{page}</span> of{" "}
        <span className="font-bold text-black">{pageCount}</span> ·{" "}
        {total.toLocaleString()} records
      </p>

      <div className="flex items-center gap-1.5">
        <button onClick={() => go(page - 1)} disabled={page <= 1} className="btn-ghost btn-sm">
          ← Prev
        </button>

        {windowed.map((p, i) =>
          p === "…" ? (
            <span key={`gap-${i}`} className="px-1.5 text-ink-300">
              …
            </span>
          ) : (
            <button
              key={p}
              onClick={() => go(p as number)}
              aria-current={p === page ? "page" : undefined}
              className={`h-8 min-w-8 rounded-lg px-2.5 text-[13px] font-bold transition ${
                p === page
                  ? "bg-black text-brand"
                  : "border border-ink-200 bg-white text-ink-600 hover:border-ink-300"
              }`}
            >
              {p}
            </button>
          ),
        )}

        <button onClick={() => go(page + 1)} disabled={page >= pageCount} className="btn-ghost btn-sm">
          Next →
        </button>
      </div>
    </nav>
  );
}

function buildWindow(page: number, total: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const out: (number | "…")[] = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(total - 1, page + 1);
  if (start > 2) out.push("…");
  for (let i = start; i <= end; i++) out.push(i);
  if (end < total - 1) out.push("…");
  out.push(total);
  return out;
}
