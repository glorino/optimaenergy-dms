import { requireSession } from "@/lib/auth";
import { listNotifications, canSendNotifications } from "@/lib/notifications";
import { sql } from "@/lib/db";
import { PageHeader } from "@/components/ui";
import { FadeIn } from "@/components/motion";
import RotatingCaption from "@/components/rotating-caption";
import NotificationsClient from "./notifications-client";

export const dynamic = "force-dynamic";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const user = await requireSession();
  const canSend = canSendNotifications(user.role);

  const [items, deptRows] = await Promise.all([
    listNotifications(user, 100),
    canSend && user.role !== "DEPARTMENT_ADMIN"
      ? sql`SELECT id, name FROM departments WHERE is_active ORDER BY name`
      : Promise.resolve([]),
  ]);

  const departments = (deptRows as Array<{ id: string; name: string}>).map((d) => ({
    id: d.id,
    name: d.name,
  }));

  // A Department Admin always writes to their own department only.
  const pinnedDept =
    user.role === "DEPARTMENT_ADMIN" && user.departmentId
      ? { id: user.departmentId, name: user.departmentName ?? "your department" }
      : null;

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={
          <RotatingCaption
            className="text-sm text-ink-500"
            captions={[
              "Messages from your Manager and administrators, all in one place.",
              "Managers and admins can announce updates to any department.",
              "The bell shows how many messages you haven't opened yet.",
              "Every send is recorded in the audit trail.",
              "Department-scoped — you only see what's meant for you.",
              "Mark everything read with a single click.",
              "File once, find instantly — and never miss an announcement.",
            ]}
          />
        }
      />

      <FadeIn>
        <NotificationsClient
          items={items}
          canSend={canSend}
          departments={departments}
          pinnedDept={pinnedDept}
        />
      </FadeIn>
    </>
  );
}
