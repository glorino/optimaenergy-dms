"use client";

import { useState } from "react";

/**
 * A user's profile photo with the initials chip as a resilient fallback.
 *
 * The avatar endpoint returns 404 for accounts without a photo, so the image
 * removes itself on error and the branded initials show through — no flash of
 * a broken image, and no server round-trip needed to decide which to render.
 */
export default function UserAvatar({
  userId,
  name,
  size = 36,
  bust,
  known,
  className = "",
}: {
  userId: string;
  name: string;
  size?: number;
  /** Cache-bust value — pass a timestamp after updating the photo. */
  bust?: number | string;
  /**
   * Whether a photo exists. `false` skips the request entirely (no 404);
   * `undefined` tries the image and falls back to initials on error.
   */
  known?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

  return (
    <span
      className={`relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-black font-extrabold text-brand ring-1 ring-inset ring-white/20 ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.36)) }}
      aria-label={name}
    >
      {initials}
      {known !== false && !failed && (
        <img
          src={`/api/users/${userId}/avatar${bust ? `?v=${bust}` : ""}`}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          onError={() => setFailed(true)}
          className="absolute inset-0 h-full w-full rounded-full object-cover"
        />
      )}
    </span>
  );
}
