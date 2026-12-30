import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { AuthError } from "@/lib/rbac";
import {
  listNotifications,
  unreadCount,
  createNotification,
  canSendNotifications,
} from "@/lib/notifications";
import { audit } from "@/lib/audit";
import { sql } from "@/lib/db";
import { clientIp, clientAgent } from "@/lib/security";

export const dynamic = "force-dynamic";

const sendSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters.").max(120),
  body: z.string().trim().min(3, "Message must be at least 3 characters.").max(2000),
  // Empty / omitted = broadcast to every department.
  departmentIds: z.array(z.string().uuid()).max(50).optional(),
});

/** GET /api/notifications?limit=20 → the caller's notifications + unread total. */
export async function GET(req: Request) {
  try {
    const user = await getSession();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

    const raw = Number(new URL(req.url).searchParams.get("limit") ?? 20);
    const limit = Number.isFinite(raw) ? Math.min(Math.max(raw, 1), 100) : 20;

    const [items, unread] = await Promise.all([
      listNotifications(user, limit),
      unreadCount(user),
    ]);
    return NextResponse.json({ items, unread });
  } catch (err) {
    console.error("[notifications:list]", err);
    return NextResponse.json({ error: "Unable to load notifications." }, { status: 500 });
  }
}

/** POST /api/notifications → send a message to chosen departments or to all. */
export async function POST(req: Request) {
  try {
    const user = await getSession();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    if (!canSendNotifications(user.role)) {
      return NextResponse.json(
        { error: "Only Managers, Department Admins and Super Admins can send notifications." },
        { status: 403 },
      );
    }

    const parsed = sendSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.errors[0]?.message ?? "Invalid notification." },
        { status: 400 },
      );
    }
    const { title, body } = parsed.data;

    // Department Admins are pinned to their own cabinet; Managers and Super
    // Admins may pick any departments — or none, which broadcasts to all.
    let targetIds: string[] = parsed.data.departmentIds ?? [];
    if (user.role === "DEPARTMENT_ADMIN") {
      if (!user.departmentId) {
        return NextResponse.json({ error: "Your account has no department." }, { status: 400 });
      }
      targetIds = [user.departmentId];
    }

    // Validate the chosen departments exist and are active.
    const targetNames: string[] = [];
    for (const id of targetIds) {
      const dept = await sql`SELECT name FROM departments WHERE id = ${id} AND is_active`;
      if (!dept.length) {
        return NextResponse.json({ error: "One of the selected departments does not exist." }, { status: 400 });
      }
      targetNames.push(String(dept[0].name));
    }

    const id = await createNotification(user, { title, body, departmentIds: targetIds });
    const targetLabel = targetIds.length ? targetNames.join(", ") : "all departments";

    await audit(
      user,
      {
        action: "notification.sent",
        entityType: "notification",
        entityId: id,
        summary: `Sent "${title}" to ${targetLabel}`,
        metadata: { title, targets: targetIds.length ? targetNames : "all departments" },
        departmentId: targetIds[0] ?? null,
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    return NextResponse.json({ ok: true, id, message: `Notification sent to ${targetLabel}.` });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[notifications:create]", err);
    return NextResponse.json({ error: "Unable to send the notification." }, { status: 500 });
  }
}
