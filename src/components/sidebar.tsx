"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { SessionUser } from "@/lib/auth";
import { ROLE_LABELS, isAdminRole, canSeeRecycleBin, canSeeArchive } from "@/lib/brand";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  tint: string;
  show: (u: SessionUser) => boolean;
}

const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: "◧", tint: "bg-brand/25 text-brand-200", show: () => true },
  { href: "/documents", label: "Documents", icon: "🗂", tint: "bg-sky-500/25 text-sky-200", show: () => true },
  { href: "/documents/new", label: "File a document", icon: "＋", tint: "bg-emerald-500/25 text-emerald-200", show: () => true },
  { href: "/notifications", label: "Notifications", icon: "🔔", tint: "bg-fuchsia-500/25 text-fuchsia-200", show: () => true },
  { href: "/recycle-bin", label: "Recycle bin", icon: "🗑", tint: "bg-rose-500/25 text-rose-200", show: (u) => canSeeRecycleBin(u.role) },
  { href: "/archive", label: "Archive", icon: "🗄", tint: "bg-violet-500/25 text-violet-200", show: (u) => canSeeArchive(u.role) },
  { href: "/departments", label: "Departments", icon: "🏢", tint: "bg-amber-500/25 text-amber-200", show: (u) => isAdminRole(u.role) },
  { href: "/users", label: "Users", icon: "👥", tint: "bg-indigo-500/25 text-indigo-200", show: (u) => isAdminRole(u.role) },
  { href: "/audit", label: "Audit log", icon: "🛡", tint: "bg-cyan-500/25 text-cyan-200", show: (u) => isAdminRole(u.role) },
  { href: "/settings", label: "Settings", icon: "⚙", tint: "bg-ink-500/40 text-ink-200", show: () => true },
];

export default function Sidebar({ user }: { user: SessionUser }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const items = NAV.filter((n) => n.show(user));

  const nav = (
    <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-4">
      {items.map((item, i) => {
        const active =
          item.href === "/dashboard"
            ? pathname === "/dashboard"
            : pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <motion.div
            key={item.href}
            initial={{ opacity: 0, x: -14 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.04 * i, duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          >
            <Link
              href={item.href}
              onClick={() => setOpen(false)}
              className={`group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition ${
                active
                  ? "bg-gradient-to-r from-brand to-brand-400 text-black shadow-brand/40"
                  : "text-ink-300 hover:bg-white/8 hover:text-white"
              }`}
            >
              <span
                aria-hidden
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-md text-[12px] transition ${
                  active ? "bg-black/15 text-black" : item.tint
                } group-hover:scale-110`}
              >
                {item.icon}
              </span>
              {item.label}
            </Link>
          </motion.div>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Mobile toggle */}
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Toggle navigation"
        className="fixed left-4 top-3.5 z-50 grid h-10 w-10 place-items-center rounded-lg bg-black text-brand shadow-pop lg:hidden"
      >
        {open ? "✕" : "☰"}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            key="scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 bg-black/50 lg:hidden"
            onClick={() => setOpen(false)}
          />
        )}
      </AnimatePresence>

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col bg-black transition-transform duration-250 lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Brand */}
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full ring-2 ring-brand/60">
            <Image
              src="/icon.png"
              alt=""
              aria-hidden
              width={40}
              height={40}
              className="h-full w-full object-contain"
            />
          </span>
          <span className="leading-none">
            <span className="block text-lg font-extrabold tracking-tight text-white">
              optima<span className="text-brand">.</span>
            </span>
            <span className="block text-[9px] font-semibold uppercase tracking-[0.2em] text-ink-400">
              Energy Resources
            </span>
          </span>
        </div>

        {nav}

        {/* Current user — always pinned and visible, even on short screens */}
        <div className="shrink-0 border-t border-white/10 px-4 py-4">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand to-brand-500 text-[13px] font-extrabold text-black">
              {user.name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-bold text-white">{user.name}</p>
              <p className="truncate text-[11px] text-ink-400">
                {ROLE_LABELS[user.role]}
                {user.departmentName ? ` · ${user.departmentName}` : " · All departments"}
              </p>
            </div>
          </div>
          <button
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST" });
              window.location.href = "/login";
            }}
            className="mt-3 w-full rounded-lg border border-white/15 px-3 py-2 text-[13px] font-semibold text-ink-300 transition hover:border-red-500/50 hover:text-red-400"
          >
            Sign out
          </button>
        </div>
      </aside>
    </>
  );
}
