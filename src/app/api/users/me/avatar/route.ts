import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { requireUser, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { rateLimit, tooMany } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * The client crops and resizes the chosen picture to a ≤320px square before
 * sending it as a data URL, so the stored BYTEA stays small (≤ ~300 KB).
 */
const avatarSchema = z.object({
  image: z
    .string()
    .regex(/^data:image\/(png|jpeg|webp);base64,/, "Upload a PNG, JPEG or WebP image.")
    .max(500_000, "That image is too large — pick a smaller photo."),
});

const MAX_BYTES = 320 * 1024;

/** Replace the caller's profile photo. */
export async function PUT(req: Request) {
  try {
    const user = requireUser(await getSession());

    const limited = await rateLimit({
      bucket: `avatar:${user.id}`,
      limit: 12,
      windowSeconds: 300,
    });
    if (!limited.allowed) return tooMany(limited.resetAt);

    const body = await req.json().catch(() => null);
    const parsed = avatarSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid image." },
        { status: 400 },
      );
    }

    const comma = parsed.data.image.indexOf(",");
    const mime = parsed.data.image.slice(5, parsed.data.image.indexOf(";"));
    const bytes = Buffer.from(parsed.data.image.slice(comma + 1), "base64");
    if (!bytes.length) {
      return NextResponse.json({ error: "The image could not be read." }, { status: 400 });
    }
    if (bytes.length > MAX_BYTES) {
      return NextResponse.json(
        { error: "That image is too large — keep it under 320 KB." },
        { status: 413 },
      );
    }

    await sql`
      UPDATE users SET avatar = ${bytes}, avatar_type = ${mime}
      WHERE id = ${user.id}
    `;

    await audit(user, {
      action: "user.avatar_updated",
      entityType: "user",
      entityId: user.id,
      summary: "Updated profile photo",
      metadata: { mime, size: bytes.length },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[users:avatar:update]", err);
    return NextResponse.json({ error: "Unable to save the photo." }, { status: 500 });
  }
}

/** Remove the caller's profile photo (back to initials). */
export async function DELETE() {
  try {
    const user = requireUser(await getSession());

    await sql`
      UPDATE users SET avatar = NULL, avatar_type = NULL WHERE id = ${user.id}
    `;

    await audit(user, {
      action: "user.avatar_updated",
      entityType: "user",
      entityId: user.id,
      summary: "Removed profile photo",
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[users:avatar:delete]", err);
    return NextResponse.json({ error: "Unable to remove the photo." }, { status: 500 });
  }
}
