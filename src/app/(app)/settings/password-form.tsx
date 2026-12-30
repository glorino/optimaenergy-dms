"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Alert } from "@/components/ui";
import { useToast } from "@/components/toast";

const POLICY = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^\w\s]).{10,}$/;

export default function PasswordForm({ forced }: { forced?: boolean }) {
  const router = useRouter();
  const { push } = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const policy = {
    length: next.length >= 10,
    case: /[a-z]/.test(next) && /[A-Z]/.test(next),
    number: /\d/.test(next),
    symbol: /[^\w\s]/.test(next),
    match: next.length > 0 && next === confirm,
    different: next.length > 0 && next !== current,
  };
  const allOk = Object.values(policy).every(Boolean);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!allOk) {
      setError("Please satisfy every password requirement.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Unable to change the password.");
        setLoading(false);
        return;
      }
      push("success", "Password changed. Other sessions were signed out.");
      setCurrent(""); setNext(""); setConfirm("");
      if (forced) {
        router.push("/dashboard");
      }
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const checks: Array<[string, boolean]> = [
    ["At least 10 characters", policy.length],
    ["Upper & lowercase letters", policy.case],
    ["At least one number", policy.number],
    ["At least one symbol", policy.symbol],
    ["Passwords match", policy.match],
    ["Different from current", policy.different],
  ];

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {error && <Alert tone="danger">{error}</Alert>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Current password" htmlFor="pw-current" required>
          <input
            id="pw-current"
            type={show ? "text" : "password"}
            autoComplete="current-password"
            className="input"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            required
          />
        </Field>
        <Field label="Confirm new password" htmlFor="pw-confirm" required>
          <input
            id="pw-confirm"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            className="input"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
          />
        </Field>
      </div>

      <Field label="New password" htmlFor="pw-new" required>
        <div className="relative">
          <input
            id="pw-new"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            className="input pr-16"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            required
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-[12px] font-semibold text-ink-400 hover:text-ink-700"
            tabIndex={-1}
          >
            {show ? "Hide" : "Show"}
          </button>
        </div>
      </Field>

      <ul className="grid gap-1.5 sm:grid-cols-2">
        {checks.map(([label, ok]) => (
          <li
            key={label}
            className={`flex items-center gap-2 text-[12.5px] transition ${
              ok ? "text-emerald-600" : "text-ink-400"
            }`}
          >
            <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full border text-[9px]">
              {ok ? "✓" : "·"}
            </span>
            {label}
          </li>
        ))}
      </ul>

      <div className="flex gap-3 pt-1">
        <Button type="submit" variant="primary" className="px-6 py-2.5" disabled={loading || !allOk}>
          {loading ? "Updating…" : "Update password"}
        </Button>
        {forced && (
          <Button type="button" variant="ghost" onClick={() => router.push("/dashboard")}>
            Do this later
          </Button>
        )}
      </div>
    </form>
  );
}
