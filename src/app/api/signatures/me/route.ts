import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { requireUser, AuthError } from "@/lib/rbac";
import { getSavedSignature, saveSignature } from "@/lib/signatures";
import { audit } from "@/lib/audit";
import { rateLimit, tooMany, clientIp, clientAgent } from "@/lib/security";

export const dynamic = "force-dynamic";

const saveSchema = z.object({
  image: z.string().min(20, "Draw or upload a signature first.").max(600_000),
  source: z.enum(["DRAWN", "UPLOADED"]).optional(),
});

/** GET /api/signatures/me — the signed-in user's reusable signature. */
export async function GET() {
  try {
    const user = requireUser(await getSession());
    const signature = await getSavedSignature(user.id);
    return NextResponse.json({ signature });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[signatures:get]", err);
    return NextResponse.json({ error: "Unable to load your signature." }, { status: 500 });
  }
}

/** PUT /api/signatures/me — create or replace the reusable signature. */
export async function PUT(req: Request) {
  try {
    const user = requireUser(await getSession());

    const limited = await rateLimit({
      bucket: `signature:${user.id}`,
      limit: 30,
      windowSeconds: 300,
    });
    if (!limited.allowed) return tooMany(limited.resetAt);

    const body = await req.json().catch(() => null);
    const parsed = saveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input." },
        { status: 400 },
      );
    }

    const signature = await saveSignature(user, {
      image: parsed.data.image,
      source: parsed.data.source ?? "DRAWN",
    });

    await audit(
      user,
      { action: "signature.saved", summary: "Saved a personal signature" },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    return NextResponse.json({ ok: true, signature });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[signatures:put]", err);
    return NextResponse.json({ error: "Unable to save your signature." }, { status: 500 });
  }
}
