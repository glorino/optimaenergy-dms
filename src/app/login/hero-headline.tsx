"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

// ---------------------------------------------------------------------------
// Rolling hero headline for the login page. Seven three-line headlines cycle
// through the same vertical roll effect used by the header captions.
// ---------------------------------------------------------------------------

type Seg = { text: string; accent?: boolean };
type Line = Seg[];

export const HERO_HEADLINES: Line[] = [
  // Each headline is exactly three lines so the block never changes height.
  [{ text: "Every file," }],
  [{ text: "digitised", accent: true }, { text: " and" }],
  [{ text: "exactly where it belongs." }],

  [{ text: "AGO and PMS" }],
  [{ text: "waybills, stock reports", accent: true }],
  [{ text: "and supplier leases." }],

  [{ text: "Retire the shelved" }],
  [{ text: "arch files", accent: true }, { text: " —" }],
  [{ text: "nothing gets lost." }],

  [{ text: "File once.", accent: true }, { text: " Find" }],
  [{ text: "instantly — by year," }],
  [{ text: "type or reference." }],

  [{ text: "Department-scoped" }],
  [{ text: "e-filing", accent: true }, { text: " with a" }],
  [{ text: "complete audit trail." }],

  [{ text: "Your records." }],
  [{ text: "Your department." }],
  [{ text: "Your ", accent: false }, { text: "permissions.", accent: true }],

  [{ text: "Secured by design —" }],
  [{ text: "every view and" }],
  [{ text: "download is ", accent: false }, { text: "logged.", accent: true }],
];

// Group the flat segment array into 7 headlines of 3 lines each.
const HEADLINES: Line[][] = [];
for (let i = 0; i < HERO_HEADLINES.length; i += 3) {
  HEADLINES.push([HERO_HEADLINES[i], HERO_HEADLINES[i + 1], HERO_HEADLINES[i + 2]]);
}

const EASE = [0.16, 1, 0.3, 1] as const;

function renderLine(line: Line, key: number): ReactNode {
  return (
    <span key={key} className="block">
      {line.map((seg, i) =>
        seg.accent ? (
          <span key={i} className="text-brand">
            {seg.text}
          </span>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
    </span>
  );
}

export default function HeroHeadline({
  intervalMs = 4200,
  className = "",
}: {
  intervalMs?: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % HEADLINES.length), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs, reduce]);

  const headline = HEADLINES[index] ?? HEADLINES[0];

  if (reduce) {
    return (
      <h1 className={className}>
        {headline.map((line, i) => renderLine(line, i))}
      </h1>
    );
  }

  return (
    <h1
      className={`relative block overflow-hidden ${className}`}
      aria-live="polite"
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={index}
          className="block"
          initial={{ y: "115%", opacity: 0 }}
          animate={{ y: "0%", opacity: 1 }}
          exit={{ y: "-115%", opacity: 0 }}
          transition={{ duration: 0.55, ease: EASE }}
        >
          {headline.map((line, i) => renderLine(line, i))}
        </motion.span>
      </AnimatePresence>
    </h1>
  );
}
