import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getSession, hashPassword, verifyPassword, validatePassword, revokeAllSessions,
} from "@/lib/auth";
import { requireUser, AuthError } from "@/lib/rbac";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { notifications } from "@/lib/mail";
import { clientIp, clientAgent, rateLimit, tooMany } from "@/lib/security";

export const dynamic = "force-dynamic";

const schema = z.object({
  currentPassword: z.string().min(1, "Enter your current password."),
  newPassword: z.string().min(1, "Enter a new password."),
});

/** Self-service password change. Always revokes other sessions. */
export async function POST(req: Request) {
  try {
    const user = requireUser(await getSession());

    const ip = clientIp(req.headers);
    const limited = await rateLimit({
      bucket: `pw-change:${user.id}`,
      limit: 10,
      windowSeconds: 300,
    });
    if (!limited.allowed) return tooMany(limited.resetAt);

    const body = await req.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input." },
        { status: 400 },
      );
    }

    const rows = await sql`SELECT password_hash FROM users WHERE id = ${user.id} LIMIT 1`;
    if (!rows.length) {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    const ok = await verifyPassword(parsed.data.currentPassword, rows[0].password_hash as string);
    if (!ok) {
      return NextResponse.json({ error: "Your current password is incorrect." }, { status: 400 });
    }

    const policy = validatePassword(parsed.data.newPassword);
    if (!policy.ok) return NextResponse.json({ error: policy.reason }, { status: 400 });

    if (parsed.data.newPassword === parsed.data.currentPassword) {
      return NextResponse.json(
        { error: "Your new password must be different from the current one." },
        { status: 400 },
      );
    }

    const hash = await hashPassword(parsed.data.newPassword);
    await sql`
      UPDATE users
      SET password_hash = ${hash}, must_change_password = FALSE,
          password_changed_at = now(), failed_attempts = 0, locked_until = NULL
      WHERE id = ${user.id}
    `;

    // Keep this session alive, drop every other one.
    await sql`
      DELETE FROM sessions
      WHERE user_id = ${user.id}
        AND id <> (SELECT id FROM sessions WHERE user_id = ${user.id}
                   ORDER BY last_seen_at DESC LIMIT 1)
    `;

    await audit(
      user,
      { action: "auth.password_changed", summary: `${user.name} changed their password` },
      { ip, userAgent: clientAgent(req.headers) },
    );

    await notifications.passwordChanged(user.email, user.name);

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[auth:password]", err);
    return NextResponse.json({ error: "Unable to change the password." }, { status: 500 });
  }
}

/** Force sign-out everywhere (security action on the settings page). */
export async function DELETE(req: Request) {
  try {
    const user = requireUser(await getSession());
    await revokeAllSessions(user.id);
    await audit(
      user,
      { action: "auth.logout", summary: `${user.name} signed out of all devices` },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );
    return NextResponse.json({ ok: true, redirect: "/login" });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Unable to sign out." }, { status: 500 });
  }
}
