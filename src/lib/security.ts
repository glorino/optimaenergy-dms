import "server-only";
import { NextResponse } from "next/server";
import { sql } from "./db";
import { env } from "./env";

// ---------------------------------------------------------------------------
// Sliding-window rate limiter backed by Postgres.
// Survives serverless cold starts and works across Vercel function instances.
// ---------------------------------------------------------------------------

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

export async function rateLimit(opts: {
  bucket: string;      // e.g. "login:192.168.0.1"
  limit: number;       // max attempts in window
  windowSeconds: number;
}): Promise<RateLimitResult> {
  const now = new Date();
  const windowStart = new Date(now.getTime() - opts.windowSeconds * 1000);

  try {
    const rows = await sql`
      INSERT INTO rate_limits (bucket, window_start)
      VALUES (${opts.bucket}, ${now})
      ON CONFLICT (bucket) DO UPDATE
        SET window_start = CASE
              WHEN rate_limits.window_start < ${windowStart} THEN ${now}
              ELSE rate_limits.window_start
            END,
            attempts = CASE
              WHEN rate_limits.window_start < ${windowStart} THEN 1
              ELSE rate_limits.attempts + 1
            END,
            updated_at = now()
      RETURNING attempts, window_start
    `;

    const attempts = Number(rows[0]?.attempts ?? 1);
    const start = new Date(rows[0].window_start as string).getTime();
    const resetAt = start + opts.windowSeconds * 1000;

    return {
      allowed: attempts <= opts.limit,
      remaining: Math.max(0, opts.limit - attempts),
      resetAt,
    };
  } catch (err) {
    // Fail open on infra errors rather than locking everyone out permanently,
    // but log loudly — this is a security control.
    console.error("[rate-limit] error:", err);
    return { allowed: true, remaining: opts.limit, resetAt: now.getTime() + 60_000 };
  }
}

export async function clearRateLimit(bucket: string): Promise<void> {
  try {
    await sql`DELETE FROM rate_limits WHERE bucket = ${bucket}`;
  } catch {
    /* non-fatal */
  }
}

/** Standard 429 response with Retry-After. */
export function tooMany(resetAt: number): NextResponse {
  const retryAfter = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
  return NextResponse.json(
    { error: "Too many attempts. Please wait before trying again." },
    { status: 429, headers: { "Retry-After": String(retryAfter) } },
  );
}

/** Client IP from Vercel/proxy headers. */
export function clientIp(headers: Headers): string {
  return (
    headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip") ||
    "unknown"
  );
}

export function clientAgent(headers: Headers): string {
  return (headers.get("user-agent") ?? "unknown").slice(0, 500);
}

/** CSRF protection for cookie-authenticated mutations (Double Submit pattern). */
export async function verifyCsrf(headers: Headers, cookieValue?: string): Promise<boolean> {
  const header = headers.get("x-optima-csrf");
  if (!header || !cookieValue) return false;
  const { safeEqual } = await import("./auth");
  return safeEqual(header, cookieValue);
}

export const CSRF_COOKIE = "optima_csrf";

export function csrfHeaders(token: string): Record<string, string> {
  return { "x-optima-csrf": token };
}

export { env };
