"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";

/**
 * Year filter — a first-class control, available on every document view.
 * Writes `?year=` so the selection survives refresh and link sharing.
 */
export default function YearFilter({
  options,
  current,
  allLabel = "All years",
}: {
  options: number[];
  current: number | null;
  allLabel?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  function select(value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set("year", value);
    else next.delete("year");
    next.delete("page");
    router.replace(`${pathname}?${next.toString()}`);
  }

  return (
    <div className="flex items-center gap-2">
      <label
        htmlFor="year-filter"
        className="hidden text-[12px] font-bold uppercase tracking-wider text-ink-400 sm:block"
      >
        Year
      </label>
      <div className="relative">
        <select
          id="year-filter"
          value={current ? String(current) : ""}
          onChange={(e) => select(e.target.value)}
          className="input cursor-pointer appearance-none py-2 pl-3 pr-9 text-[13px] font-semibold"
        >
          <option value="">{allLabel}</option>
          {options.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-400">
          ▾
        </span>
      </div>
    </div>
  );
}
