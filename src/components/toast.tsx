"use client";

import { createContext, useCallback, useContext, useState } from "react";

// ---------------------------------------------------------------------------
// Lightweight client-side toast system (no external dependency).
// ---------------------------------------------------------------------------

export interface Toast {
  id: number;
  tone: "success" | "error" | "info";
  message: string;
}

const ToastContext = createContext<{
  push: (tone: Toast["tone"], message: string) => void;
}>({ push: () => {} });

export function useToast() {
  return useContext(ToastContext);
}

let nextId = 1;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const push = useCallback((tone: Toast["tone"], message: string) => {
    const id = nextId++;
    setToasts((t) => [...t, { id, tone, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 top-4 z-[100] flex flex-col items-center gap-2 px-4 no-print"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex max-w-md items-start gap-2.5 rounded-lg px-4 py-3 text-sm font-medium shadow-pop animate-slide-up ${
              t.tone === "success"
                ? "bg-black text-white"
                : t.tone === "error"
                  ? "bg-red-600 text-white"
                  : "bg-brand text-black"
            }`}
          >
            <span aria-hidden className="mt-0.5">
              {t.tone === "success" ? "✓" : t.tone === "error" ? "✕" : "ℹ"}
            </span>
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
