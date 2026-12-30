import { requireSession } from "@/lib/auth";
import { sql } from "@/lib/db";
import { ROLE_LABELS, ROLE_CAPABILITIES, type Capability } from "@/lib/brand";
import { PageHeader, Card, Badge, Avatar, formatDateTime, Alert } from "@/components/ui";
import RotatingCaption from "@/components/rotating-caption";
import PasswordForm from "./password-form";
import SessionsPanel from "./sessions-panel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

const CAP_LABELS: Partial<Record<Capability, string>> = {
  "department:create": "Create departments",
  "department:read:any": "View all departments",
  "department:update": "Edit departments",
  "department:delete": "Deactivate departments",
  "user:create": "Create user accounts",
  "user:read:any": "View all users",
  "user:update:any": "Edit any account",
  "user:reset_password": "Reset passwords",
  "document:read": "View documents",
  "document:create": "File documents",
  "document:update": "Edit documents",
  "document:delete": "Delete documents",
  "document:download": "Download files",
  "audit:read": "Read the audit log",
  "settings:manage": "Manage system settings",
};

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ force?: string }>;
}) {
  const user = await requireSession();
  const sp = await searchParams;

  const [sessions, recentActivity] = await Promise.all([
    sql`
      SELECT id, ip_address, user_agent, created_at, last_seen_at, expires_at
      FROM sessions
      WHERE user_id = ${user.id}
      ORDER BY last_seen_at DESC
      LIMIT 10
    `,
    sql`
      SELECT action, summary, created_at, ip_address
      FROM audit_logs
      WHERE actor_id = ${user.id}
      ORDER BY created_at DESC
      LIMIT 8
    `,
  ]);

  const capabilities = ROLE_CAPABILITIES[user.role] ?? [];

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle={
          <RotatingCaption
            className="text-sm text-ink-500"
            captions={[
              "Your profile, security and access rights.",
              "Every AGO and PMS record — filed, secured and one search away.",
              "From the archive binder to the cloud — nothing gets lost.",
              "Department-scoped e-filing with a complete audit trail.",
              "File once. Find instantly — by year, type, product or reference.",
              "Your records, your department, your permissions.",
              "Secured by design — every view and download is logged.",
            ]}
          />
        }
      />

      {sp.force === "1" && (
        <div className="mb-6">
          <Alert tone="warning" title="Set a new password">
            Your administrator issued a temporary password. Choose a new one before
            continuing to use the system.
          </Alert>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {/* ------------------------------------------------- Profile */}
          <Card>
            <h2 className="mb-5 text-base font-bold text-black">Profile</h2>
            <div className="flex items-center gap-4">
              <Avatar name={user.name} size={60} />
              <div className="min-w-0">
                <p className="truncate text-lg font-extrabold text-black">{user.name}</p>
                <p className="truncate text-sm text-ink-500">{user.email}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Badge tone="brand">{ROLE_LABELS[user.role]}</Badge>
                  <Badge tone="neutral">
                    {user.departmentName ?? "All departments"}
                  </Badge>
                </div>
              </div>
            </div>

            <dl className="mt-6 grid gap-x-6 gap-y-3.5 sm:grid-cols-2">
              <Detail label="Department" value={user.departmentName ?? "— all departments"} />
              <Detail label="Role" value={ROLE_LABELS[user.role]} />
              <Detail label="Email" value={user.email} />
              <Detail label="Account ID" value={<code className="text-[12px]">{user.id}</code>} />
            </dl>
          </Card>

          {/* --------------------------------------------- Password */}
          <Card>
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-base font-bold text-black">Change password</h2>
              {user.mustChangePassword && <Badge tone="warning">Action required</Badge>}
            </div>
            <PasswordForm forced={Boolean(sp.force === "1" || user.mustChangePassword)} />
          </Card>

          {/* -------------------------------------------- Activity */}
          <Card>
            <h2 className="mb-5 text-base font-bold text-black">Recent activity</h2>
            {(recentActivity as unknown as Array<Record<string, unknown>>).length ? (
              <ol className="space-y-3.5">
                {(recentActivity as unknown as Array<Record<string, unknown>>).map((a, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] leading-snug text-ink-700">
                        {String(a.summary ?? a.action)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-400">
                        {formatDateTime(String(a.created_at))}
                        {a.ip_address ? ` · ${String(a.ip_address)}` : ""}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[13px] text-ink-400">No activity recorded yet.</p>
            )}
          </Card>
        </div>

        {/* ------------------------------------------------ Side column */}
        <aside className="space-y-6">
          <Card>
            <h2 className="mb-4 text-base font-bold text-black">Your access</h2>
            <p className="mb-4 text-[13px] leading-relaxed text-ink-500">
              Your role <strong className="text-black">{ROLE_LABELS[user.role]}</strong> grants:
            </p>
            <ul className="space-y-2.5">
              {capabilities.map((c) => (
                <li key={c} className="flex items-start gap-2.5 text-[13px] text-ink-700">
                  <span className="mt-0.5 text-brand">✓</span>
                  {CAP_LABELS[c] ?? c}
                </li>
              ))}
            </ul>
            {user.role === "STAFF" && (
              <p className="mt-4 rounded-lg bg-ink-50 px-3.5 py-3 text-[12px] leading-relaxed text-ink-500">
                You can see documents filed in{" "}
                <strong className="text-ink-700">{user.departmentName}</strong> only.
                Managers and Super Admins see every department.
              </p>
            )}
          </Card>

          <SessionsPanel
            sessions={(sessions as unknown as Array<Record<string, unknown>>).map((s) => ({
              id: String(s.id),
              ip: String(s.ip_address ?? "unknown"),
              device: String(s.user_agent ?? "Unknown device").slice(0, 90),
              lastSeen: String(s.last_seen_at),
              current: false,
            }))}
          />
        </aside>
      </div>
    </>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="border-b border-ink-50 pb-3">
      <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-400">{label}</dt>
      <dd className="mt-1 break-words text-sm text-black">{value}</dd>
    </div>
  );
}
