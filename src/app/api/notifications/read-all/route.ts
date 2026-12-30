import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { markAllRead } from "@/lib/notifications";

export const dynamic = "force-dynamic";

/** POST /api/notifications/read-all → clear the bell badge. */
export async function POST() {
  try {
    const user = await getSession();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

    const changed = await markAllRead(user);
    return NextResponse.json({ ok: true, changed });
  } catch (err) {
    console.error("[notifications:read-all]", err);
    return NextResponse.json({ error: "Unable to update notifications." }, { status: 500 });
  }
}
