import { NextResponse } from "next/server";
import { destroySession, getSession } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { clientIp, clientAgent } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = await getSession();
  if (user) {
    await audit(user, { action: "auth.logout", summary: `${user.name} signed out` }, {
      ip: clientIp(req.headers),
      userAgent: clientAgent(req.headers),
    });
  }
  await destroySession();
  return NextResponse.json({ ok: true, redirect: "/login" });
}
