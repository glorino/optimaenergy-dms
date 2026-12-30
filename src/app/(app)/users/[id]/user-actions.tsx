"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/toast";
import { ROLE_LABELS, type Role } from "@/lib/brand";

export default function UserActions({
  userId,
  currentRole,
  actorRole,
  isActive,
  departmentId,
  isSelf,
}: {
  userId: string;
  currentRole: Role;
  actorRole: Role;
  isActive: boolean;
  departmentId: string | null;
  isSelf: boolean;
}) {
  const router = useRouter();
  const { push } = useToast();
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resetPw, setResetPw] = useState<string | null>(null);

  const isSuperAdmin = actorRole === "SUPER_ADMIN";

  async function patch(body: Record<string, unknown>, okMessage: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        push("error", data.error ?? "Action failed.");
        return;
      }
      push("success", okMessage);
      router.refresh();
    } catch {
      push("error", "Network error.");
    } finally {
      setBusy(false);
      setMenu(false);
    }
  }

  async function resetPassword() {
    setBusy(true);
    try {
      const res = await fetch(`/api/users/${userId}`, { method: "PUT" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        push("error", data.error ?? "Reset failed.");
        return;
      }
      setResetPw(data.temporaryPassword);
      router.refresh();
    } catch {
      push("error", "Network error.");
    } finally {
      setBusy(false);
      setMenu(false);
    }
  }

  return (
    <>
      {resetPw && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-pop animate-slide-up">
            <h3 className="text-base font-extrabold text-black">Temporary password</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-ink-500">
              This has also been emailed to the user. It is shown once — copy it now.
            </p>
            <code className="mt-4 block break-all rounded-lg bg-ink-50 px-4 py-3.5 font-mono text-[15px] font-bold text-black">
              {resetPw}
            </code>
            <div className="mt-5 flex gap-3">
              <button
                className="btn-ghost flex-1 py-2.5"
                onClick={() => setResetPw(null)}
              >
                Close
              </button>
              <button
                className="btn-primary flex-1 py-2.5"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(resetPw);
                    push("success", "Copied.");
                  } catch {
                    push("error", "Clipboard blocked — select and copy manually.");
                  }
                }}
              >
                Copy password
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="relative">
        <button onClick={() => setMenu((m) => !m)} disabled={busy} className="btn-dark px-4 py-2.5">
          {busy ? "Working…" : "Actions ▾"}
        </button>

        {menu && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setMenu(false)} />
            <div className="absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-lg border border-ink-100 bg-white py-1.5 shadow-pop">
              {isSuperAdmin && currentRole !== "SUPER_ADMIN" && (
                <RoleItem
                  label="Promote to Manager"
                  onClick={() => patch({ role: "MANAGER" }, "Role updated to Manager.")}
                />
              )}
              {isSuperAdmin && currentRole !== "SUPER_ADMIN" && (
                <RoleItem
                  label="Set as Department Admin"
                  onClick={() =>
                    patch({ role: "DEPARTMENT_ADMIN" }, "Role updated to Department Admin.")
                  }
                />
              )}
              {isSuperAdmin && currentRole !== "STAFF" && (
                <RoleItem
                  label="Demote to Staff"
                  onClick={() => patch({ role: "STAFF" }, "Role updated to Staff.")}
                />
              )}

              {isSuperAdmin && departmentId && (
                <RoleItem
                  label="Promote to Manager (global)"
                  onClick={() => patch({ role: "MANAGER" }, "Promoted to Manager.")}
                />
              )}

              <div className="my-1.5 h-px bg-ink-100" />

              {canReset(actorRole, currentRole) && (
                <RoleItem label="🔑 Reset password" onClick={resetPassword} />
              )}

              {!isSelf && (
                <>
                  {isActive ? (
                    <RoleItem
                      label="Disable account"
                      danger
                      onClick={() => {
                        if (confirm("Disable this account? All sessions will end immediately."))
                          patch({ isActive: false }, "Account disabled.");
                      }}
                    />
                  ) : (
                    <RoleItem
                      label="Re-enable account"
                      onClick={() => patch({ isActive: true }, "Account re-enabled.")}
                    />
                  )}
                </>
              )}

              {isSelf && (
                <div className="px-4 py-2.5 text-[12px] text-ink-400">
                  You cannot disable or change your own role.
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}

function canReset(actorRole: Role, targetRole: Role) {
  if (targetRole === "SUPER_ADMIN" && actorRole !== "SUPER_ADMIN") return false;
  if (actorRole === "DEPARTMENT_ADMIN") return targetRole === "STAFF";
  return actorRole === "SUPER_ADMIN" || actorRole === "MANAGER";
}

function RoleItem({
  label,
  onClick,
  danger,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`block w-full px-4 py-2.5 text-left text-[13px] font-semibold transition ${
        danger ? "text-red-600 hover:bg-red-50" : "text-ink-700 hover:bg-ink-50"
      }`}
    >
      {label}
    </button>
  );
}
