import { NextResponse } from "next/server";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Health probe for uptime monitoring — never exposes configuration. */
export async function GET() {
  try {
    const rows = await sql`SELECT 1 AS ok`;
    const ok = rows[0]?.ok === 1;
    return NextResponse.json(
      { status: ok ? "ok" : "degraded", service: "optima-dms", time: new Date().toISOString() },
      { status: ok ? 200 : 503 },
    );
  } catch (err) {
    return NextResponse.json(
      { status: "error", service: "optima-dms", time: new Date().toISOString() },
      { status: 503 },
    );
  }
}
