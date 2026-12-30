import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession, createSession, hashPassword, verifyPassword } from "@/lib/auth";
import { sql } from "@/lib/db";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { rateLimit, clearRateLimit, tooMany, clientIp, clientAgent } from "@/lib/security";
import { notifications } from "@/lib/mail";
import { ROLE_LABELS, type Role } from "@/lib/brand";

export const dynamic = "force-dynamic";

const loginSchema = z.object({
  // Email address or the unique username issued to the account.
  email: z.string().trim().min(3, "Enter your email address or username.").max(254),
  password: z.string().min(1, "Password is required."),
});

/** Device fingerprint used for the "new sign-in" alert email. */
function describeDevice(ua: string): string {
  const os =
    /windows/i.test(ua) ? "Windows"
    : /mac os|macintosh/i.test(ua) ? "macOS"
    : /android/i.test(ua) ? "Android"
    : /iphone|ipad|ios/i.test(ua) ? "iOS"
    : /linux/i.test(ua) ? "Linux"
    : "Unknown OS";
  const browser =
    /edg\//i.test(ua) ? "Edge"
    : /chrome\//i.test(ua) ? "Chrome"
    : /firefox\//i.test(ua) ? "Firefox"
    : /safari\//i.test(ua) ? "Safari"
    : "Browser";
  return `${browser} on ${os}`;
}

export async function POST(req: Request) {
  const ip = clientIp(req.headers);
  const ua = clientAgent(req.headers);

  // Throttle per-IP and per-email so credential stuffing is ineffective.
  const ipLimit = await rateLimit({ bucket: `login:ip:${ip}`, limit: 20, windowSeconds: 300 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input." },
      { status: 400 },
    );
  }

  const email = parsed.data.email.toLowerCase();
  const emailLimit = await rateLimit({
    bucket: `login:email:${email}`,
    limit: env.LOGIN_MAX_ATTEMPTS,
    windowSeconds: env.LOGIN_LOCK_MINUTES * 60,
  });

  if (!ipLimit.allowed) return tooMany(ipLimit.resetAt);
  if (!emailLimit.allowed) return tooMany(emailLimit.resetAt);

  const rows = await sql`
    SELECT u.*, d.name AS department_name
    FROM users u
    LEFT JOIN departments d ON d.id = u.department_id
    WHERE lower(u.email) = ${email} OR lower(u.username) = ${email}
    LIMIT 1
  `;

  // Constant-shape response: never reveal whether the address exists.
  const genericError = NextResponse.json(
    { error: "Email, username or password is incorrect." },
    { status: 401 },
  );

  if (!rows.length) {
    await audit(null, { action: "auth.login_failed", summary: `Failed login for unknown address` },
      { ip, userAgent: ua });
    return genericError;
  }

  const user = rows[0];

  if (user.locked_until && new Date(user.locked_until as string) > new Date()) {
    await audit(
      { id: user.id, name: user.name, role: user.role, email: user.email, departmentId: user.department_id, departmentName: user.department_name, mustChangePassword: false },
      { action: "auth.account_locked", summary: `Attempt while locked: ${email}` },
      { ip, userAgent: ua },
    );
    return NextResponse.json(
      { error: `Account temporarily locked. Try again after ${new Date(user.locked_until as string).toLocaleTimeString("en-GB")}.` },
      { status: 423 },
    );
  }

  const ok = await verifyPassword(parsed.data.password, user.password_hash as string);

  if (!ok) {
    const attempts = Number(user.failed_attempts ?? 0) + 1;
    const shouldLock = attempts >= env.LOGIN_MAX_ATTEMPTS;
    await sql`
      UPDATE users
      SET failed_attempts = ${attempts},
          locked_until = ${shouldLock ? new Date(Date.now() + env.LOGIN_LOCK_MINUTES * 60_000) : (user.locked_until as string | null)}
      WHERE id = ${user.id}
    `;
    await audit(
      { id: user.id, name: user.name, role: user.role, email: user.email, departmentId: user.department_id, departmentName: user.department_name, mustChangePassword: false },
      { action: "auth.login_failed", summary: `Bad password for ${email} (attempt ${attempts})`,
        metadata: { attempts, locked: shouldLock } },
      { ip, userAgent: ua },
    );
    if (shouldLock) {
      await clearRateLimit(`login:email:${email}`);
      await notifications.loginAlert(user.email as string, user.name as string, ip, describeDevice(ua)).catch(() => {});
    }
    return genericError;
  }

  if (!user.is_active) {
    await audit(
      { id: user.id, name: user.name, role: user.role, email: user.email, departmentId: user.department_id, departmentName: user.department_name, mustChangePassword: false },
      { action: "auth.login_failed", summary: `Inactive account: ${email}` },
      { ip, userAgent: ua },
    );
    return NextResponse.json(
      { error: "This account has been deactivated. Contact your administrator." },
      { status: 403 },
    );
  }

  const sessionUser = {
    id: user.id as string,
    email: user.email as string,
    name: user.name as string,
    role: user.role as Role,
    departmentId: user.department_id as string | null,
    departmentName: (user.department_name as string | null) ?? null,
    mustChangePassword: Boolean(user.must_change_password),
  };

  await createSession(sessionUser, { ip, userAgent: ua });

  await sql`
    UPDATE users
    SET failed_attempts = 0, locked_until = NULL,
        last_login_at = now(), last_login_ip = ${ip}
    WHERE id = ${user.id}
  `;

  await clearRateLimit(`login:email:${email}`);

  await audit(sessionUser, { action: "auth.login", summary: `${sessionUser.name} signed in` },
    { ip, userAgent: ua });

  // New device / new location alert (best-effort, non-blocking).
  if (user.last_login_ip && user.last_login_ip !== ip) {
    notifications
      .loginAlert(sessionUser.email, sessionUser.name, ip, describeDevice(ua))
      .catch(() => {});
  }

  return NextResponse.json({
    ok: true,
    redirect: sessionUser.mustChangePassword ? "/settings?force=1" : "/dashboard",
    mustChangePassword: sessionUser.mustChangePassword,
    role: sessionUser.role,
    roleLabel: ROLE_LABELS[sessionUser.role],
  });
}
