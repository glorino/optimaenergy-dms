"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Alert } from "@/components/ui";
import { useToast } from "@/components/toast";
import { ROLE_LABELS, type Role } from "@/lib/brand";

interface Dept {
  id: string;
  name: string;
}

export default function NewUserDialog({
  departments,
  currentUserRole,
  defaultDepartmentId,
}: {
  departments: Dept[];
  currentUserRole: Role;
  defaultDepartmentId?: string;
}) {
  const router = useRouter();
  const { push } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "STAFF" as Role,
    departmentId: defaultDepartmentId ?? "",
    jobTitle: "",
    phone: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [generated, setGenerated] = useState(false);

  const isGlobal = currentUserRole === "SUPER_ADMIN" || currentUserRole === "MANAGER";
  const isSuperAdmin = currentUserRole === "SUPER_ADMIN";

  // Only offer roles this actor is allowed to grant.
  const roleOptions: Role[] = isSuperAdmin
    ? ["SUPER_ADMIN", "MANAGER", "DEPARTMENT_ADMIN", "STAFF"]
    : currentUserRole === "MANAGER"
      ? ["MANAGER", "DEPARTMENT_ADMIN", "STAFF"]
      : ["STAFF"];

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function generatePassword() {
    const lower = "abcdefghijkmnopqrstuvwxyz";
    const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const digits = "23456789";
    const symbols = "!@#$%&*?-_=+";
    const all = lower + upper + digits + symbols;
    const pick = (s: string) => s[Math.floor(Math.random() * s.length)];
    const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
    for (let i = 0; i < 12; i++) chars.push(all[Math.floor(Math.random() * all.length)]);
    for (let i = chars.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    set("password", chars.join(""));
    setGenerated(true);
  }

  const needsDept = !isGlobal || form.role === "STAFF" || form.role === "DEPARTMENT_ADMIN";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (needsDept && !form.departmentId) {
      setError("Select a department for this user.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          departmentId: form.departmentId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Unable to create the account.");
        setLoading(false);
        return;
      }
      push("success", `Account created for ${form.name}. Credentials emailed.`);
      setOpen(false);
      setForm({
        name: "", email: "", password: "", role: "STAFF",
        departmentId: defaultDepartmentId ?? "", jobTitle: "", phone: "",
      });
      setGenerated(false);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="btn-primary px-4 py-2.5">
        ＋ Add user
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white shadow-pop animate-slide-up sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-ink-100 px-6 py-4">
              <div>
                <h2 className="text-base font-extrabold text-black">Add user</h2>
                <p className="mt-0.5 text-[13px] text-ink-500">
                  Creates a login profile tied to a department.
                </p>
              </div>
              <button
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="grid h-8 w-8 place-items-center rounded-lg text-ink-400 hover:bg-ink-100 hover:text-black"
              >
                ✕
              </button>
            </div>

            <form onSubmit={submit} className="space-y-4 px-6 py-5">
              {error && <Alert tone="danger">{error}</Alert>}

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name" htmlFor="u-name" required>
                  <input
                    id="u-name"
                    className="input"
                    placeholder="e.g. Adaeze Okonkwo"
                    value={form.name}
                    onChange={(e) => set("name", e.target.value)}
                    required
                    autoFocus
                  />
                </Field>

                <Field label="Email address" htmlFor="u-email" required>
                  <input
                    id="u-email"
                    type="email"
                    className="input"
                    placeholder="name@optimaenergyresources.com"
                    value={form.email}
                    onChange={(e) => set("email", e.target.value)}
                    required
                  />
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Department"
                  htmlFor="u-dept"
                  required={needsDept}
                  hint={isGlobal ? "Staff always belong to one department." : undefined}
                >
                  <select
                    id="u-dept"
                    className="input cursor-pointer"
                    value={form.departmentId}
                    onChange={(e) => set("departmentId", e.target.value)}
                    required={needsDept}
                    disabled={!isGlobal}
                  >
                    <option value="">
                      {isGlobal ? "Select a department…" : "Your department"}
                    </option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Role" htmlFor="u-role" required>
                  <select
                    id="u-role"
                    className="input cursor-pointer"
                    value={form.role}
                    onChange={(e) => set("role", e.target.value as Role)}
                  >
                    {roleOptions.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Job title" htmlFor="u-title">
                  <input
                    id="u-title"
                    className="input"
                    placeholder="e.g. Operations Officer"
                    value={form.jobTitle}
                    onChange={(e) => set("jobTitle", e.target.value)}
                  />
                </Field>
                <Field label="Phone" htmlFor="u-phone">
                  <input
                    id="u-phone"
                    className="input"
                    placeholder="+234 …"
                    value={form.phone}
                    onChange={(e) => set("phone", e.target.value)}
                  />
                </Field>
              </div>

              <Field
                label="Temporary password"
                htmlFor="u-pw"
                required
                hint="They will be asked to change it on first sign-in. Minimum 10 characters with upper, lower, number and symbol."
              >
                <div className="flex gap-2">
                  <input
                    id="u-pw"
                    className="input font-mono"
                    value={form.password}
                    onChange={(e) => {
                      set("password", e.target.value);
                      setGenerated(false);
                    }}
                    required
                    minLength={10}
                  />
                  <button
                    type="button"
                    onClick={generatePassword}
                    className="btn-ghost btn-sm shrink-0 px-3"
                  >
                    Generate
                  </button>
                </div>
              </Field>

              {generated && form.password && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-800">
                  <strong>Copy this now</strong> — it is also emailed to {form.email || "the user"}.
                </div>
              )}

              <div className="rounded-lg bg-ink-50 px-4 py-3 text-[12px] leading-relaxed text-ink-500">
                <strong className="text-ink-700">
                  {ROLE_LABELS[form.role]}
                </strong>{" "}
                —{" "}
                {form.role === "SUPER_ADMIN"
                  ? "Full system access, all departments, settings and audit log."
                  : form.role === "MANAGER"
                    ? "Sees all departments, creates departments and users."
                    : form.role === "DEPARTMENT_ADMIN"
                      ? "Manages users and documents within one department."
                      : "Files and views documents within their own department only."}
              </div>

              <div className="flex gap-3 pt-1">
                <Button type="button" variant="ghost" className="flex-1 py-2.5" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  className="flex-1 py-2.5"
                  disabled={loading || !form.name || !form.email || !form.password || (needsDept && !form.departmentId)}
                >
                  {loading ? "Creating…" : "Create account"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
