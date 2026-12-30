"use client";

import { useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Field, Alert } from "@/components/ui";

export default function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.error ?? "Unable to sign in. Please try again.");
        setLoading(false);
        return;
      }

      const next = params.get("next");
      router.push(data.redirect ?? next ?? "/dashboard");
      router.refresh();
    } catch {
      setError("Network error. Check your connection and try again.");
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {error && <Alert tone="danger">{error}</Alert>}

      <Field label="Email or username" htmlFor="email" required>
        <input
          id="email"
          type="text"
          autoComplete="username"
          className="input"
          placeholder="you@optimaenergyresources.com or j.okonkwo"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoFocus
        />
      </Field>

      <Field label="Password" htmlFor="password" required>
        <div className="relative">
          <input
            id="password"
            type={show ? "text" : "password"}
            autoComplete="current-password"
            className="input pr-16"
            placeholder="••••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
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

      <Button
        type="submit"
        variant="primary"
        className="w-full py-3 text-[15px]"
        disabled={loading || !email || !password}
      >
        {loading ? "Signing in…" : "Sign in"}
      </Button>

      <p className="pt-1 text-center text-[13px] text-ink-500">
        Forgotten your password?{" "}
        <a
          href="mailto:support@optimaenergyresources.com?subject=Optima%20DMS%20-%20Password%20reset"
          className="font-semibold text-brand-600 hover:underline"
        >
          Contact your administrator
        </a>
      </p>
    </form>
  );
}
