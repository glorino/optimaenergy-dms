"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import UserAvatar from "@/components/user-avatar";
import { useToast } from "@/components/toast";

/**
 * Profile photo controls for the Settings page.
 *
 * The chosen picture is centre-cropped to a square and scaled to 320×320 in
 * the browser before upload, so the server only ever stores a small image.
 */
export default function AvatarPanel({
  userId,
  name,
  hasPhoto,
  children,
}: {
  userId: string;
  name: string;
  /** Whether a photo currently exists (from the session) — avoids a 404. */
  hasPhoto?: boolean;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const { push } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [bust, setBust] = useState(0);
  const [photo, setPhoto] = useState<boolean | undefined>(hasPhoto);

  async function onPick(file: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      push("error", "Choose a PNG, JPEG or WebP image.");
      return;
    }
    setBusy(true);
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("decode failed"));
        img.src = url;
      });
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 320;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      ctx.drawImage(
        img,
        (img.naturalWidth - side) / 2,
        (img.naturalHeight - side) / 2,
        side,
        side,
        0,
        0,
        320,
        320,
      );
      URL.revokeObjectURL(url);

      let dataUrl = canvas.toDataURL("image/webp", 0.85);
      if (!dataUrl.startsWith("data:image/webp")) {
        dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      }

      const res = await fetch("/api/users/me/avatar", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: dataUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        push("error", data.error ?? "Unable to save the photo.");
        return;
      }
      push("success", "Profile photo updated.");
      setBust(Date.now());
      setPhoto(true);
      router.refresh();
    } catch {
      push("error", "That image could not be processed — try another photo.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function removePhoto() {
    if (!confirm("Remove your profile photo? Your initials will be shown instead.")) return;
    setBusy(true);
    try {
      const res = await fetch("/api/users/me/avatar", { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        push("error", data.error ?? "Unable to remove the photo.");
        return;
      }
      push("success", "Profile photo removed.");
      setBust(Date.now());
      setPhoto(false);
      router.refresh();
    } catch {
      push("error", "Network error.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <UserAvatar userId={userId} name={name} size={72} bust={bust} known={photo} />

      <div className="min-w-0 flex-1">{children}</div>

      <div className="no-print flex shrink-0 flex-col gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => onPick(e.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="btn-ghost px-3.5 py-2 text-[13px]"
        >
          {busy ? "Saving…" : "📷 Change photo"}
        </button>
        <button
          type="button"
          onClick={removePhoto}
          disabled={busy}
          className="px-3.5 py-2 text-[13px] font-semibold text-ink-400 transition hover:text-red-600"
        >
          Remove
        </button>
      </div>
    </div>
  );
}
