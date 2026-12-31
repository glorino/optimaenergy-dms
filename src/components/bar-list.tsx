"use client";

import { motion, useReducedMotion } from "framer-motion";

// ---------------------------------------------------------------------------
// Refined horizontal bar list used by the dashboard's "By document type" and
// "By department" panels: tinted initial chips, animated gradient fills with a
// travelling shine, percentage + count pills, and a hover lift per row.
// ---------------------------------------------------------------------------

export type BarRow = { key: string; count: number };

type Tone = {
  /** Gradient painted across the fill. */
  bar: string;
  /** Glow colour used by the fill's shadow. */
  glow: string;
  /** Tinted count pill + initial chip. */
  soft: string;
  strong: string;
};

const TONES: Tone[] = [
  { bar: "linear-gradient(90deg,#FF9C08,#FFC253)", glow: "rgba(255,156,8,0.45)", soft: "#FFF3DF", strong: "#B06400" },
  { bar: "linear-gradient(90deg,#0EA5E9,#38BDF8)", glow: "rgba(14,165,233,0.40)", soft: "#E0F5FE", strong: "#0369A1" },
  { bar: "linear-gradient(90deg,#10B981,#34D399)", glow: "rgba(16,185,129,0.40)", soft: "#DCFCE7", strong: "#047857" },
  { bar: "linear-gradient(90deg,#8B5CF6,#A78BFA)", glow: "rgba(139,92,246,0.40)", soft: "#EDE9FE", strong: "#5B21B6" },
  { bar: "linear-gradient(90deg,#F43F5E,#FB7185)", glow: "rgba(244,63,94,0.38)", soft: "#FFE4E6", strong: "#BE123C" },
  { bar: "linear-gradient(90deg,#F59E0B,#FBBF24)", glow: "rgba(245,158,11,0.40)", soft: "#FEF3C7", strong: "#B45309" },
  { bar: "linear-gradient(90deg,#6366F1,#818CF8)", glow: "rgba(99,102,241,0.38)", soft: "#E0E7FF", strong: "#4338CA" },
  { bar: "linear-gradient(90deg,#06B6D4,#22D3EE)", glow: "rgba(6,182,212,0.40)", soft: "#CFFAFE", strong: "#0E7490" },
];

const EASE = [0.16, 1, 0.3, 1] as const;
const MAX_ROWS = 7;

function initial(label: string): string {
  const clean = label.trim();
  return (clean[0] ?? "?").toUpperCase();
}

export default function BarList({
  rows,
  caption,
}: {
  rows: BarRow[];
  /** Shown under the panel heading, e.g. "8 records · 4 types". */
  caption?: string;
}) {
  const reduce = useReducedMotion();
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  const shown = rows.slice(0, MAX_ROWS);
  const overflow = rows.length - shown.length;

  return (
    <div>
      {caption ? (
        <p className="mb-4 text-[12px] font-medium text-ink-400">{caption}</p>
      ) : null}

      <ul className="space-y-1">
        {shown.map((r, i) => {
          const tone = TONES[i % TONES.length];
          const pct = total > 0 ? Math.max(1, Math.round((r.count / total) * 100)) : 0;
          // Bar length mirrors the share shown next to it, with a small floor
          // so single-count rows stay visible.
          const width = Math.max(6, pct);

          return (
            <motion.li
              key={r.key}
              className="group -mx-2.5 rounded-xl px-2.5 py-2 transition-colors duration-200 hover:bg-ink-50"
              initial={reduce ? false : { opacity: 0, y: 8 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-40px" }}
              transition={{ duration: 0.4, delay: i * 0.05, ease: EASE }}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[12px] font-bold transition-transform duration-200 group-hover:scale-110"
                  style={{ background: tone.soft, color: tone.strong }}
                  aria-hidden
                >
                  {initial(r.key)}
                </span>

                <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-ink-800">
                  {r.key}
                </span>

                <span className="shrink-0 text-[12px] font-medium tabular-nums text-ink-400">
                  {pct}%
                </span>

                <span
                  className="min-w-[36px] shrink-0 rounded-lg px-2 py-0.5 text-center text-[12.5px] font-bold tabular-nums"
                  style={{ background: tone.soft, color: tone.strong }}
                >
                  {r.count}
                </span>
              </div>

              <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink-100 shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)]">
                <motion.div
                  className="relative h-full rounded-full"
                  style={{
                    background: tone.bar,
                    boxShadow: `0 2px 10px ${tone.glow}`,
                  }}
                  initial={reduce ? { width: `${width}%` } : { width: "0%" }}
                  whileInView={{ width: `${width}%` }}
                  viewport={{ once: true, margin: "-40px" }}
                  transition={{ duration: 0.9, delay: 0.1 + i * 0.07, ease: EASE }}
                >
                  {!reduce && (
                    <span className="absolute inset-y-0 left-0 w-1/3 animate-shine bg-gradient-to-r from-transparent via-white/60 to-transparent" />
                  )}
                </motion.div>
              </div>
            </motion.li>
          );
        })}
      </ul>

      {overflow > 0 ? (
        <p className="mt-3 pl-1 text-[12px] font-medium text-ink-400">
          +{overflow} more — open the full list above
        </p>
      ) : null}
    </div>
  );
}
