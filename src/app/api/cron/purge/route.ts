import { NextResponse } from "next/server";
import { purgeDueDocuments } from "@/lib/documents";

export const dynamic = "force-dynamic";

/**
 * Housekeeping: move Recycle Bin records whose 30-day grace period has
 * expired into the permanent Archive.
 *
 * Triggered daily by the Vercel cron defined in vercel.json (Vercel Hobby
 * allows one run per day). Vercel sends `Authorization: Bearer ${CRON_SECRET}`
 * automatically when CRON_SECRET is configured; the Recycle Bin page also runs
 * the same sweep opportunistically, so records never linger even if the cron
 * is unavailable.
 */
async function isAuthorized(req: Request): Promise<boolean> {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true; // cron disabled — opportunistic sweeps still apply
  const header = req.headers.get("authorization") ?? "";
  return header === `Bearer ${secret}`;
}

export async function GET(req: Request) {
  try {
    if (!(await isAuthorized(req))) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    const moved = await purgeDueDocuments();
    return NextResponse.json({ ok: true, movedToArchive: moved });
  } catch (err) {
    console.error("[cron:purge]", err);
    return NextResponse.json({ error: "Purge failed." }, { status: 500 });
  }
}
