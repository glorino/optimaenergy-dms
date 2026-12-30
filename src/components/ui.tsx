import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";

// ---------------------------------------------------------------------------
// Shared UI primitives — the Optima design system.
// ---------------------------------------------------------------------------

export function Logo({
  size = "md",
  invert = false,
}: {
  size?: "sm" | "md" | "lg";
  invert?: boolean;
}) {
  const dims = { sm: "h-7", md: "h-9", lg: "h-12" }[size];
  return (
    <span className={`flex items-center gap-2.5 ${dims}`}>
      <span
        aria-hidden
        className="relative block h-full aspect-square rounded-full bg-brand shrink-0"
      >
        <span className="absolute inset-[26%] rounded-full bg-black" />
        <span className="absolute inset-[40%] rounded-full bg-brand" />
      </span>
      <span className="leading-none">
        <span
          className={`block font-extrabold tracking-tight ${
            size === "lg" ? "text-2xl" : size === "md" ? "text-lg" : "text-base"
          } ${invert ? "text-white" : "text-black"}`}
        >
          optima<span className="text-brand">.</span>
        </span>
        <span
          className={`block text-[9px] font-semibold uppercase tracking-[0.22em] ${
            invert ? "text-ink-300" : "text-ink-400"
          }`}
        >
          Energy Resources
        </span>
      </span>
    </span>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "dark" | "ghost" | "danger" };
export function Button({ variant = "ghost", className = "", children, ...rest }: BtnProps) {
  const cls = {
    primary: "btn-primary",
    dark: "btn-dark",
    ghost: "btn-ghost",
    danger: "btn-danger",
  }[variant];
  return (
    <button className={`${cls} ${className}`} {...rest}>
      {children}
    </button>
  );
}

type LinkBtnProps = AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: "primary" | "dark" | "ghost" | "danger" };
export function LinkButton({ variant = "ghost", className = "", children, ...rest }: LinkBtnProps) {
  const cls = {
    primary: "btn-primary",
    dark: "btn-dark",
    ghost: "btn-ghost",
    danger: "btn-danger",
  }[variant];
  return (
    <a className={`${cls} ${className}`} {...rest}>
      {children}
    </a>
  );
}

export function Card({
  children,
  className = "",
  padded = true,
}: {
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <div className={`card ${padded ? "p-5 sm:p-6" : ""} ${className}`}>{children}</div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-tight text-black sm:text-[28px]">
          {title}
        </h1>
        {subtitle && <div className="mt-1.5 text-sm text-ink-500">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

const TONES: Record<string, string> = {
  success: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  warning: "bg-amber-50 text-amber-700 ring-amber-600/20",
  danger: "bg-red-50 text-red-700 ring-red-600/20",
  neutral: "bg-ink-100 text-ink-600 ring-ink-500/20",
  muted: "bg-ink-50 text-ink-400 ring-ink-400/20",
  brand: "bg-brand/15 text-brand-700 ring-brand/40",
  info: "bg-sky-50 text-sky-700 ring-sky-600/20",
  violet: "bg-violet-50 text-violet-700 ring-violet-600/20",
};

export function Badge({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode;
  tone?: keyof typeof TONES | string;
  className?: string;
}) {
  return (
    <span className={`badge ring-1 ring-inset ${TONES[tone] ?? TONES.neutral} ${className}`}>
      {children}
    </span>
  );
}

export function Empty({
  icon = "📄",
  title,
  description,
  action,
}: {
  icon?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-ink-200 bg-white px-6 py-14 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-brand/10 text-2xl">
        {icon}
      </div>
      <h3 className="text-base font-bold text-black">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-ink-500">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      aria-label="Loading"
      className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent ${className}`}
    />
  );
}

// ---------------------------------------------------------------------------
// Colourful stat tiles — each metric gets its own gradient personality.
// ---------------------------------------------------------------------------
type StatTone = "brand" | "sky" | "emerald" | "violet";

const STAT_TONES: Record<StatTone, { wrap: string; label: string; value: string; hint: string; chip: string }> = {
  brand: {
    wrap: "border-brand/35 bg-gradient-to-br from-brand/20 via-brand/[0.07] to-white",
    label: "text-brand-700",
    value: "text-black",
    hint: "text-brand-800/80",
    chip: "bg-brand text-black",
  },
  sky: {
    wrap: "border-sky-300/60 bg-gradient-to-br from-sky-500/16 via-sky-500/[0.06] to-white",
    label: "text-sky-600",
    value: "text-sky-950",
    hint: "text-sky-700/80",
    chip: "bg-sky-500 text-white",
  },
  emerald: {
    wrap: "border-emerald-300/60 bg-gradient-to-br from-emerald-500/16 via-emerald-500/[0.06] to-white",
    label: "text-emerald-600",
    value: "text-emerald-950",
    hint: "text-emerald-700/80",
    chip: "bg-emerald-500 text-white",
  },
  violet: {
    wrap: "border-violet-300/60 bg-gradient-to-br from-violet-500/16 via-violet-500/[0.06] to-white",
    label: "text-violet-600",
    value: "text-violet-950",
    hint: "text-violet-700/80",
    chip: "bg-violet-500 text-white",
  },
};

export function Stat({
  label,
  value,
  hint,
  tone = "brand",
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: StatTone;
  icon?: ReactNode;
  /** @deprecated use `tone` */
  accent?: boolean;
}) {
  const t = STAT_TONES[tone] ?? STAT_TONES.brand;
  return (
    <div className={`card relative overflow-hidden p-5 ${t.wrap}`}>
      {/* Decorative corner ribbon */}
      <span
        aria-hidden
        className="absolute -right-6 -top-6 h-20 w-20 rotate-12 rounded-2xl bg-white/50"
      />
      <div className="relative flex items-start justify-between gap-2">
        <p className={`text-[11px] font-bold uppercase tracking-[0.14em] ${t.label}`}>{label}</p>
        {icon && (
          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sm ${t.chip}`}>
            {icon}
          </span>
        )}
      </div>
      <p className={`relative mt-2 text-[30px] font-extrabold leading-none tracking-tight ${t.value}`}>
        {value}
      </p>
      {hint && <p className={`relative mt-2 text-xs ${t.hint}`}>{hint}</p>}
    </div>
  );
}

/** Product chip — AGO and PMS are two distinct products. */
export function ProductBadge({
  product,
  full = false,
  className = "",
}: {
  product: string;
  full?: boolean;
  className?: string;
}) {
  const TONE: Record<string, string> = {
    AGO: "bg-amber-100 text-amber-800 ring-amber-600/25",
    PMS: "bg-sky-100 text-sky-800 ring-sky-600/25",
    DPK: "bg-emerald-100 text-emerald-800 ring-emerald-600/25",
    JET_A1: "bg-violet-100 text-violet-800 ring-violet-600/25",
  };
  const LABEL: Record<string, string> = {
    AGO: "AGO · Automotive Gas Oil (Diesel)",
    PMS: "PMS · Premium Motor Spirit (Petrol)",
    DPK: "DPK · Dual Purpose Kerosene",
    JET_A1: "JET A-1 · Aviation Turbine Fuel",
    OTHER: "Other",
  };
  return (
    <span
      className={`badge ring-1 ring-inset ${TONE[product] ?? TONES.muted} ${className}`}
      title={LABEL[product] ?? product}
    >
      {full ? LABEL[product] ?? product : product.replace("_", " ")}
    </span>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="label">
        {label}
        {required && <span className="ml-1 text-brand">*</span>}
      </label>
      {children}
      {error ? (
        <p className="mt-1.5 text-xs font-medium text-red-600">{error}</p>
      ) : hint ? (
        <p className="hint">{hint}</p>
      ) : null}
    </div>
  );
}

export function Alert({
  tone = "danger",
  title,
  children,
}: {
  tone?: "danger" | "success" | "warning" | "info";
  title?: string;
  children: ReactNode;
}) {
  const styles = {
    danger: "border-red-200 bg-red-50 text-red-800",
    success: "border-emerald-200 bg-emerald-50 text-emerald-800",
    warning: "border-amber-200 bg-amber-50 text-amber-800",
    info: "border-sky-200 bg-sky-50 text-sky-800",
  }[tone];
  return (
    <div className={`rounded-lg border px-4 py-3 text-sm ${styles}`} role="alert">
      {title && <p className="mb-1 font-bold">{title}</p>}
      <div className="leading-relaxed">{children}</div>
    </div>
  );
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full bg-black font-bold text-brand"
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden
    >
      {initials || "?"}
    </span>
  );
}

export function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

export function timeAgo(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 2592000) return `${Math.floor(s / 86400)}d ago`;
  return formatDate(d);
}

export { Link };
