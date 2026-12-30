"use client";

import { useEffect } from "react";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app-error]", error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
      <div className="grid h-16 w-16 place-items-center rounded-2xl bg-red-50 text-3xl">
        ⚠
      </div>
      <h1 className="mt-5 text-xl font-extrabold text-black">Something went wrong</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-500">
        An unexpected error occurred. Your data is safe — try again, or go back to
        the dashboard.
      </p>
      {error.digest && (
        <p className="mt-3 font-mono text-[11px] text-ink-300">Ref: {error.digest}</p>
      )}
      <div className="mt-7 flex gap-3">
        <button onClick={reset} className="btn-primary px-5 py-2.5">
          Try again
        </button>
        <a href="/dashboard" className="btn-ghost px-5 py-2.5">
          Dashboard
        </a>
      </div>
    </div>
  );
}
