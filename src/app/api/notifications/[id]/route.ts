import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { markRead } from "@/lib/notifications";

export const dynamic = "force-dynamic";

/** POST /api/notifications/[id] → mark one notification as read. */
export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSession();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

    const { id } = await ctx.params;
    const ok = await markRead(user, id);
    if (!ok) return NextResponse.json({ error: "Notification not found." }, { status: 404 });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[notifications:read]", err);
    return NextResponse.json({ error: "Unable to update the notification." }, { status: 500 });
  }
}
