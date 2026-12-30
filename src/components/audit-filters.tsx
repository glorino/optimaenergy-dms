"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";

interface Opt {
  value: string;
  label: string;
}

export default function AuditFilters({
  departments,
  actions,
  activeCount,
}: {
  departments: Opt[];
  actions: Opt[];
  activeCount: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const get = (k: string) => params.get(k) ?? "";

  function set(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    router.replace(`${pathname}?${next.toString()}`);
  }

  const cls = "input cursor-pointer py-2 pl-3 pr-8 text-[13px] font-semibold";

  return (
    <div className="card p-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative">
          <input
            aria-label="Search audit log"
            placeholder="Search actor or detail…"
            defaultValue={get("q")}
            onKeyDown={(e) => {
              if (e.key === "Enter") set("q", (e.target as HTMLInputElement).value);
            }}
            onBlur={(e) => set("q", e.target.value)}
            className="input py-2 text-[13px] sm:w-56"
          />
        </div>

        <div className="relative">
          <select
            aria-label="Action"
            value={get("action")}
            onChange={(e) => set("action", e.target.value)}
            className={cls}
          >
            <option value="">Action: All</option>
            {actions.map((a) => (
              <option key={a.value} value={a.value}>{a.label}</option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-ink-400">
            ▾
          </span>
        </div>

        {departments.length > 0 && (
          <div className="relative">
            <select
              aria-label="Department"
              value={get("department")}
              onChange={(e) => set("department", e.target.value)}
              className={cls}
            >
              <option value="">Department: All</option>
              {departments.map((d) => (
                <option key={d.value} value={d.value}>{d.label}</option>
              ))}
            </select>
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-ink-400">
              ▾
            </span>
          </div>
        )}

        <input
          type="date"
          aria-label="From date"
          defaultValue={get("from")}
          onChange={(e) => set("from", e.target.value)}
          className="input py-2 text-[13px]"
        />
        <input
          type="date"
          aria-label="To date"
          defaultValue={get("to")}
          onChange={(e) => set("to", e.target.value)}
          className="input py-2 text-[13px]"
        />

        {activeCount > 0 && (
          <button onClick={() => router.replace(pathname)} className="btn-ghost btn-sm ml-auto">
            Clear ({activeCount})
          </button>
        )}
      </div>
    </div>
  );
}
