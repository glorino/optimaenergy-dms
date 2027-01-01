import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Serves a user's profile photo to any signed-in account.
 * 404 when the account has no photo — the client falls back to initials.
 */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getSession();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const { id } = await ctx.params;
    const rows = await sql`
      SELECT avatar, avatar_type FROM users
      WHERE id = ${id} AND is_active
    `;
    if (!rows.length || !rows[0].avatar) {
      return NextResponse.json({ error: "No profile photo." }, { status: 404 });
    }

    const c = rows[0].avatar;
    const bytes =
      typeof c === "string"
        ? Buffer.from(c.replace(/^\\x/, ""), "hex")
        : Buffer.from(c as Uint8Array);

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": String(rows[0].avatar_type || "image/png"),
        "Content-Length": String(bytes.byteLength),
        // Short cache: fresh after a change, but not re-fetched every render.
        "Cache-Control": "private, max-age=60",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("[users:avatar]", err);
    return NextResponse.json({ error: "Unable to read the photo." }, { status: 500 });
  }
}
