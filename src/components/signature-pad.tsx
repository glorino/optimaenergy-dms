"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// ---------------------------------------------------------------------------
// Digital signature pad.
//
//  • Draws with mouse, finger or stylus (pen pressure widens the stroke).
//  • Undo / clear, plus an "upload signature image" fallback.
//  • Emits a transparent-background PNG data URL on every change, or null
//    when the pad is empty — so a signature is optional until it is signed.
//  • touch-action: none keeps a finger from scrolling the page while signing.
// ---------------------------------------------------------------------------

type Point = { x: number; y: number; p: number };

export type SignatureMode = "draw" | "upload";

const INK = "#0A0A0A";
const BASE_WIDTH = 2.1;

export default function SignaturePad({
  value = null,
  onChange,
  onModeChange,
  height = 190,
  disabled = false,
  id = "signature",
}: {
  value?: string | null;
  onChange?: (dataUrl: string | null) => void;
  /** Reports whether the current signature was drawn or uploaded. */
  onModeChange?: (mode: SignatureMode) => void;
  height?: number;
  disabled?: boolean;
  id?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<Point[][]>([]);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const drawingRef = useRef(false);
  const currentRef = useRef<Point[]>([]);

  const [mode, setMode] = useState<SignatureMode>("draw");
  const [hasInk, setHasInk] = useState(Boolean(value));
  const [uploadName, setUploadName] = useState<string | null>(null);

  // Tell the parent whether the signature was drawn or uploaded (for the audit
  // record and the "how it was signed" label).
  useEffect(() => {
    onModeChange?.(mode);
  }, [mode, onModeChange]);

  /** Redraw the whole pad from the stored strokes + optional uploaded image. */
  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = wrap.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));

    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Uploaded signature first, so drawn ink sits on top of it.
    const img = imageRef.current;
    if (img && img.complete && img.naturalWidth) {
      const scale = Math.min((w * 0.8) / img.naturalWidth, (h * 0.72) / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      ctx.globalAlpha = 1;
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    }

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = INK;

    for (const stroke of strokesRef.current) {
      if (stroke.length === 1) {
        const pt = stroke[0];
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, (BASE_WIDTH * (0.7 + pt.p)) / 2, 0, Math.PI * 2);
        ctx.fillStyle = INK;
        ctx.fill();
        continue;
      }
      for (let i = 1; i < stroke.length; i++) {
        const a = stroke[i - 1];
        const b = stroke[i];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineWidth = BASE_WIDTH * (0.7 + (a.p + b.p) / 2);
        ctx.stroke();
      }
    }
  }, []);

  /** Publish the current pad as a PNG data URL (or null when empty). */
  const emit = useCallback(() => {
    const canvas = canvasRef.current;
    const empty = strokesRef.current.length === 0 && !imageRef.current;
    setHasInk(!empty);
    if (!onChange) return;
    if (empty || !canvas) {
      lastEmittedRef.current = null;
      onChange(null);
      return;
    }
    const url = canvas.toDataURL("image/png");
    lastEmittedRef.current = url;
    onChange(url);
  }, [onChange]);

  // Keep the canvas sized to its container (resize, sidebar open/close, fonts).
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => redraw());
    ro.observe(wrap);
    redraw();
    return () => ro.disconnect();
  }, [redraw]);

  // Adopt an externally supplied signature (e.g. the user's saved one) — but
  // never re-import a value this pad itself just emitted, otherwise undo would
  // fight against a flattened copy of the strokes.
  const lastEmittedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!value || value === lastEmittedRef.current) return;
    const img = new Image();
    img.onload = () => {
      imageRef.current = img;
      redraw();
      setHasInk(true);
    };
    img.src = value;
    // Only re-import when the value changes identity, not on every emit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const localPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pressure =
      e.pointerType === "pen" && e.pressure > 0 ? Math.min(1.6, e.pressure * 1.8) : 1;
    return { x: e.clientX - rect.left, y: e.clientY - rect.top, p: pressure };
  };

  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled || mode !== "draw") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    currentRef.current = [localPoint(e)];
    redraw();
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    currentRef.current.push(localPoint(e));
    // Draw only the newest segment for smooth, cheap updates.
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const pts = currentRef.current;
    if (!ctx || pts.length < 2) return;
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    ctx.setTransform(window.devicePixelRatio || 1, 0, 0, window.devicePixelRatio || 1, 0, 0);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineWidth = BASE_WIDTH * (0.7 + (a.p + b.p) / 2);
    ctx.stroke();
  };

  const end = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (currentRef.current.length) strokesRef.current.push(currentRef.current);
    currentRef.current = [];
    redraw();
    emit();
  };

  const clear = () => {
    strokesRef.current = [];
    imageRef.current = null;
    setUploadName(null);
    redraw();
    emit();
  };

  const undo = () => {
    strokesRef.current.pop();
    redraw();
    emit();
  };

  const onUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        imageRef.current = img;
        setUploadName(file.name);
        redraw();
        emit();
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="rounded-xl border border-ink-100 bg-white p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-ink-50 p-1">
          {(["draw", "upload"] as SignatureMode[]).map((m) => (
            <button
              key={m}
              type="button"
              disabled={disabled}
              onClick={() => setMode(m)}
              className={`rounded-md px-3 py-1.5 text-[12px] font-semibold transition ${
                mode === m
                  ? "bg-white text-black shadow-sm"
                  : "text-ink-500 hover:text-black"
              }`}
            >
              {m === "draw" ? "✍ Draw" : "🖼 Upload"}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {uploadName && (
            <span className="max-w-[160px] truncate text-[11px] text-ink-400">{uploadName}</span>
          )}
          <button
            type="button"
            disabled={disabled || !hasInk}
            onClick={undo}
            className="rounded-md px-2.5 py-1.5 text-[12px] font-semibold text-ink-500 transition hover:bg-ink-50 hover:text-black disabled:opacity-40"
          >
            ↶ Undo
          </button>
          <button
            type="button"
            disabled={disabled || !hasInk}
            onClick={clear}
            className="rounded-md px-2.5 py-1.5 text-[12px] font-semibold text-ink-500 transition hover:bg-ink-50 hover:text-black disabled:opacity-40"
          >
            ✕ Clear
          </button>
        </div>
      </div>

      <div
        ref={wrapRef}
        className="relative overflow-hidden rounded-lg border border-dashed border-ink-200 bg-[#FCFCFC]"
        style={{ height }}
      >
        {/* Baseline — fades away once there is ink. */}
        {!hasInk && (
          <div className="pointer-events-none absolute inset-x-6 bottom-9 flex items-end justify-between">
            <span className="h-px flex-1 bg-ink-200" />
            <span className="ml-3 pb-0.5 text-[11px] font-medium uppercase tracking-wide text-ink-300">
              {mode === "draw" ? "Sign here with finger, mouse or stylus" : "Upload your signature"}
            </span>
          </div>
        )}

        <canvas
          id={id}
          ref={canvasRef}
          className="absolute inset-0 h-full w-full"
          style={{ touchAction: "none", cursor: disabled ? "not-allowed" : "crosshair" }}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerLeave={end}
          onPointerCancel={end}
        />

        {mode === "upload" && (
          <label className="absolute inset-0 grid cursor-pointer place-items-center bg-white/70 backdrop-blur-[1px]">
            <span className="rounded-lg bg-white px-4 py-2 text-[13px] font-semibold text-black shadow-card ring-1 ring-ink-100">
              {uploadName ? "Replace signature image" : "Choose signature image (PNG/JPG)"}
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={disabled}
              className="hidden"
              onChange={(e) => onUpload(e.target.files?.[0])}
            />
          </label>
        )}
      </div>

      <p className="mt-2 text-[11px] text-ink-400">
        Signed with {mode === "draw" ? "hand/stylus input" : "an uploaded image"} · recorded in the
        audit trail with your name, time and IP.
      </p>
    </div>
  );
}
