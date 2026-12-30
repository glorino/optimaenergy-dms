"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Alert } from "@/components/ui";
import { useToast } from "@/components/toast";

export default function NewDepartmentDialog({ trigger }: { trigger?: React.ReactNode }) {
  const router = useRouter();
  const { push } = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function autoCode(value: string) {
    const words = value.trim().split(/\s+/).filter(Boolean);
    const c =
      words.length >= 2
        ? words.slice(0, 3).map((w) => w[0]).join("")
        : words[0]?.slice(0, 4) ?? "";
    setCode(c.toUpperCase().replace(/[^A-Z0-9]/g, ""));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/departments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, code, description }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Unable to create the department.");
        setLoading(false);
        return;
      }
      push("success", `Department “${name}” created.`);
      setOpen(false);
      setName(""); setCode(""); setDescription("");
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
        ＋ New department
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white shadow-pop animate-slide-up sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-ink-100 px-6 py-4">
              <div>
                <h2 className="text-base font-extrabold text-black">New department</h2>
                <p className="mt-0.5 text-[13px] text-ink-500">
                  Creates a new e-filing cabinet.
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

              <Field label="Department name" htmlFor="dept-name" required>
                <input
                  id="dept-name"
                  className="input"
                  placeholder="e.g. Trading & Supply"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!code || code === autoCodePreview(name)) autoCode(e.target.value);
                  }}
                  required
                  autoFocus
                />
              </Field>

              <Field
                label="Code"
                htmlFor="dept-code"
                required
                hint="Short identifier used in references, e.g. TRD"
              >
                <input
                  id="dept-code"
                  className="input font-mono uppercase"
                  placeholder="TRD"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))}
                  maxLength={12}
                  required
                />
              </Field>

              <Field label="Description" htmlFor="dept-desc">
                <textarea
                  id="dept-desc"
                  className="input min-h-[84px] resize-y"
                  placeholder="What does this department file?"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={400}
                />
              </Field>

              <div className="flex gap-3 pt-1">
                <Button type="button" variant="ghost" className="flex-1 py-2.5" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" className="flex-1 py-2.5" disabled={loading || !name || !code}>
                  {loading ? "Creating…" : "Create department"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

function autoCodePreview(value: string) {
  const words = value.trim().split(/\s+/).filter(Boolean);
  return (
    words.length >= 2
      ? words.slice(0, 3).map((w) => w[0]).join("")
      : words[0]?.slice(0, 4) ?? ""
  ).toUpperCase().replace(/[^A-Z0-9]/g, "");
}
