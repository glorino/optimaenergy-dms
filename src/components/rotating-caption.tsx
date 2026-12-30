"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

// ---------------------------------------------------------------------------
// Rollover (roll-up) caption for the page header.
// Seven captions cycle through the focus line with a vertical roll effect.
// ---------------------------------------------------------------------------

export const HEADER_CAPTIONS = [
  "Every AGO and PMS record — filed, secured and one search away.",
  "Waybills, stock reports and supplier leases, organised by year.",
  "From the archive binder to the cloud — nothing gets lost.",
  "Department-scoped e-filing with a complete audit trail.",
  "File once. Find instantly — by year, type, product or reference.",
  "Your records, your department, your permissions.",
  "Secured by design — every view and download is logged.",
];

const EASE = [0.16, 1, 0.3, 1] as const;

export default function RotatingCaption({
  captions = HEADER_CAPTIONS,
  intervalMs = 3400,
  className = "",
}: {
  captions?: readonly string[];
  intervalMs?: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (reduce || captions.length < 2) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % captions.length), intervalMs);
    return () => clearInterval(t);
  }, [captions.length, intervalMs, reduce]);

  const caption = captions[index] ?? "";

  if (reduce) {
    return <span className={className}>{caption}</span>;
  }

  return (
    <span
      className={`relative block overflow-hidden ${className}`}
      aria-live="polite"
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={caption}
          className="block"
          initial={{ y: "115%", opacity: 0 }}
          animate={{ y: "0%", opacity: 1 }}
          exit={{ y: "-115%", opacity: 0 }}
          transition={{ duration: 0.5, ease: EASE }}
        >
          {caption}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
