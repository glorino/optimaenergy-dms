"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";

interface Option {
  value: string;
  label: string;
}

/**
 * Faceted filter bar. Every control writes straight to the URL so filters are
 * shareable, bookmarkable and survive a refresh.
 */
export default function DocumentFilters({
  departments,
  types,
  products,
  statuses,
  activeCount,
}: {
  departments: Option[];
  types: Option[];
  products: Option[];
  statuses: Option[];
  activeCount: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);

  const get = (k: string) => params.get(k) ?? "";

  function set(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    router.replace(`${pathname}?${next.toString()}`);
  }

  function clear() {
    router.replace(pathname);
  }

  const selectCls =
    "input cursor-pointer appearance-none py-2 pl-3 pr-8 text-[13px] font-semibold";

  return (
    <div className="card p-3">
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Department (only meaningful for global roles) */}
        {departments.length > 1 && (
          <Select
            label="Department"
            value={get("department")}
            options={departments}
            onChange={(v) => set("department", v)}
            cls={selectCls}
          />
        )}

        <Select
          label="Type"
          value={get("type")}
          options={types}
          onChange={(v) => set("type", v)}
          cls={selectCls}
        />

        <Select
          label="Product"
          value={get("product")}
          options={products}
          onChange={(v) => set("product", v)}
          cls={selectCls}
        />

        <Select
          label="Status"
          value={get("status")}
          options={statuses}
          onChange={(v) => set("status", v)}
          cls={selectCls}
        />

        <Select
          label="Sort"
          value={get("sort") || "newest"}
          options={[
            { value: "newest", label: "Newest first" },
            { value: "oldest", label: "Oldest first" },
            { value: "title", label: "Title A–Z" },
            { value: "year", label: "Year (desc)" },
          ]}
          onChange={(v) => set("sort", v)}
          cls={selectCls}
        />

        <div className="ml-auto flex items-center gap-2">
          {activeCount > 0 && (
            <button onClick={clear} className="btn-ghost btn-sm">
              Clear ({activeCount})
            </button>
          )}
          <button
            onClick={() => setOpen((o) => !o)}
            className="btn-ghost btn-sm md:hidden"
            aria-expanded={open}
          >
            {open ? "Fewer filters" : "More filters"}
          </button>
        </div>
      </div>

      {open && (
        <div className="mt-3 grid gap-2.5 border-t border-ink-100 pt-3 md:hidden">
          <Select
            label="Department"
            value={get("department")}
            options={departments}
            onChange={(v) => set("department", v)}
            cls={selectCls}
          />
          <Select
            label="Type"
            value={get("type")}
            options={types}
            onChange={(v) => set("type", v)}
            cls={selectCls}
          />
        </div>
      )}
    </div>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
  cls,
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (v: string) => void;
  cls: string;
}) {
  return (
    <div className="relative">
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cls}
      >
        <option value="">{label}: All</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-ink-400">
        ▾
      </span>
    </div>
  );
}
