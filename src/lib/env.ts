// ---------------------------------------------------------------------------
// Centralised, validated environment configuration.
// Fails fast at boot rather than deep inside a request handler.
// ---------------------------------------------------------------------------

import { APP_ORIGIN } from "@/lib/app-url";

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) {
    throw new Error(
      `[env] Missing required environment variable: ${name}. ` +
        `Set it in .env.local (dev) or in Vercel → Project Settings → Environment Variables (prod).`,
    );
  }
  return v;
}

export const env = {
  // Neon Postgres (pooled connection string supplied by the client)
  DATABASE_URL: required("DATABASE_URL"),

  // Session signing — a 32+ byte random secret. Generate with:
  //   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
  SESSION_SECRET: required("SESSION_SECRET"),

  // Hostinger SMTP
  SMTP_HOST: process.env.SMTP_HOST ?? "smtp.hostinger.com",
  SMTP_PORT: Number(process.env.SMTP_PORT ?? 465),
  SMTP_SECURE: (process.env.SMTP_SECURE ?? "true") !== "false",
  SMTP_USER: required("SMTP_USER"),
  SMTP_PASS: required("SMTP_PASS"),
  SMTP_FROM: process.env.SMTP_FROM ?? "Optima Energy Resources <noreply@optimaenergyresources.com>",

  // App — always the production origin (see src/lib/app-url.ts)
  APP_URL: APP_ORIGIN,
  APP_NAME: process.env.NEXT_PUBLIC_APP_NAME ?? "Optima Energy Resources",
  SUPPORT_EMAIL: process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "support@optimaenergyresources.com",
  NODE_ENV: process.env.NODE_ENV ?? "development",

  // Security tuning
  SESSION_TTL_HOURS: Number(process.env.SESSION_TTL_HOURS ?? 12),
  SESSION_IDLE_MINUTES: Number(process.env.SESSION_IDLE_MINUTES ?? 120),
  MAX_UPLOAD_MB: Number(process.env.MAX_UPLOAD_MB ?? 25),
  LOGIN_MAX_ATTEMPTS: Number(process.env.LOGIN_MAX_ATTEMPTS ?? 5),
  LOGIN_LOCK_MINUTES: Number(process.env.LOGIN_LOCK_MINUTES ?? 15),
} as const;

export const isProd = env.NODE_ENV === "production";
