import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import bcrypt from "bcryptjs";
import { env } from "./env";
import { sql } from "./db";
import type { Role } from "./brand";

const secret = new TextEncoder().encode(env.SESSION_SECRET);
const COOKIE_NAME = "optima_session";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  departmentId: string | null;
  departmentName: string | null;
  mustChangePassword: boolean;
  /** Whether a profile photo exists — lets the UI skip the avatar request. */
  hasAvatar?: boolean;
}

interface TokenPayload {
  sid: string; // session record id (enables server-side revocation)
  uid: string;
}

// ---------------------------------------------------------------------------
// Password hashing
// ---------------------------------------------------------------------------

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/** Minimum 10 chars, mixed case + digit + symbol. */
export const PASSWORD_POLICY =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^\w\s]).{10,}$/;

export function validatePassword(pw: string): { ok: boolean; reason?: string } {
  if (pw.length < 10) return { ok: false, reason: "Must be at least 10 characters." };
  if (!PASSWORD_POLICY.test(pw))
    return {
      ok: false,
      reason:
        "Must contain an uppercase letter, a lowercase letter, a number and a symbol.",
    };
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Opaque session tokens — random 32 bytes, stored hashed (SHA-256) so a DB
// leak never exposes a usable token.
// ---------------------------------------------------------------------------

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(user: SessionUser, meta: { ip: string; userAgent: string }) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 3600_000);

  const rows = await sql`
    INSERT INTO sessions (id, user_id, token_hash, ip_address, user_agent, expires_at)
    VALUES (gen_random_uuid(), ${user.id}, ${hashToken(token)}, ${meta.ip}, ${meta.userAgent}, ${expiresAt})
    RETURNING id
  `;

  const sid = rows[0].id as string;

  const jwt = await new SignJWT({ sid, uid: user.id })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(secret);

  const store = await cookies();
  store.set(COOKIE_NAME, jwt, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });

  return { sid, token };
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const raw = store.get(COOKIE_NAME)?.value;
  if (raw) {
    try {
      const { payload } = await jwtVerify(raw, secret);
      if (payload.sid) {
        await sql`DELETE FROM sessions WHERE id = ${payload.sid as string}`;
      }
    } catch {
      /* token already invalid — nothing to revoke */
    }
  }
  store.delete(COOKIE_NAME);
}

export async function revokeAllSessions(userId: string): Promise<void> {
  await sql`DELETE FROM sessions WHERE user_id = ${userId}`;
}

/**
 * Resolves the current user from the session cookie.
 * Returns null when unauthenticated, expired, revoked, or the account is disabled.
 */
export async function getSession(): Promise<SessionUser | null> {
  const store = await cookies();
  const raw = store.get(COOKIE_NAME)?.value;
  if (!raw) return null;

  let payload: TokenPayload;
  try {
    const { payload: p } = await jwtVerify<TokenPayload>(raw, secret);
    payload = p as unknown as TokenPayload;
  } catch {
    return null;
  }
  if (!payload.sid || !payload.uid) return null;

  const rows = await sql`
    SELECT s.id AS session_id, s.expires_at, s.last_seen_at,
           u.id, u.email, u.name, u.role, u.department_id, u.is_active,
           u.must_change_password, u.avatar IS NOT NULL AS has_avatar,
           d.name AS department_name
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN departments d ON d.id = u.department_id
    WHERE s.id = ${payload.sid}
      AND s.user_id = ${payload.uid}
      AND s.expires_at > now()
  `;

  if (!rows.length) return null;

  const r = rows[0];
  if (!r.is_active) return null;

  // Idle timeout — bump last_seen_at only when the gap exceeds 60s to avoid
  // writing on every single request.
  const lastSeen = r.last_seen_at ? new Date(r.last_seen_at as string).getTime() : 0;
  if (Date.now() - lastSeen > 60_000) {
    await sql`UPDATE sessions SET last_seen_at = now() WHERE id = ${payload.sid}`;
    if (lastSeen && Date.now() - lastSeen > env.SESSION_IDLE_MINUTES * 60_000) {
      await sql`DELETE FROM sessions WHERE id = ${payload.sid}`;
      return null;
    }
  }

  return {
    id: r.id as string,
    email: r.email as string,
    name: r.name as string,
    role: r.role as Role,
    departmentId: r.department_id as string | null,
    departmentName: (r.department_name as string | null) ?? null,
    mustChangePassword: Boolean(r.must_change_password),
    hasAvatar: Boolean(r.has_avatar),
  };
}

/** Constant-time comparison helper for tokens/secrets. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/**
 * Page-level guard: returns the session or redirects to login.
 * Never use a non-null assertion on getSession() — Next renders layouts and
 * pages together, so a page can execute before the layout's redirect lands.
 */
export async function requireSession(): Promise<SessionUser> {
  const user = await getSession();
  if (!user) redirect("/login?reason=expired");
  return user;
}
