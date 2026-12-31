// ---------------------------------------------------------------------------
// Canonical public origin of the app.
//
// Absolute URLs — Open Graph/WhatsApp previews, emails, unsubscribe links —
// must always point at production. A `localhost` value (e.g. copied from
// .env.local into Vercel) is therefore ignored and replaced with the real
// domain, so a misconfigured environment can never ship a broken link.
// ---------------------------------------------------------------------------

const FALLBACK = "https://optimaenergy.vercel.app";

function resolveAppOrigin(): string {
  const raw = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim();
  if (!raw) return FALLBACK;

  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const isLocal =
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "[::1]";
    if (isLocal) return FALLBACK;
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch {
    return FALLBACK;
  }
}

/** Production origin, no trailing slash — e.g. `https://optimaenergy.vercel.app`. */
export const APP_ORIGIN = resolveAppOrigin();
