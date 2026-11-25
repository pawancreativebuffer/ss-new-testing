"use client";

/**
 * Pointer-based canvas signature pad (replaces the legacy jQuery Signature Pad, CLAUDE.md §9).
 * Exposes an imperative handle so a parent form can pull the captured PNG data-URI on submit
 * and clear it afterwards. Strokes are drawn with `pointer` events so it works with mouse,
 * touch, and stylus. Mirrors the attendance feature's pad (same per-feature convention).
 */
import {
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { Button } from "@/components/ui/button";

export interface SignaturePadHandle {
  /** PNG data-URI of the drawing, or null when nothing has been drawn. */
  toDataURL: () => string | null;
  clear: () => void;
  isEmpty: () => boolean;
}

export const SignaturePad = forwardRef<
  SignaturePadHandle,
  { className?: string; height?: number }
>(function SignaturePad({ className, height = 160 }, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const dirty = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(false);

  function point(e: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function start(e: ReactPointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    drawing.current = true;
    last.current = point(e);
    canvasRef.current?.setPointerCapture(e.pointerId);
  }

  function move(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    const from = last.current;
    if (!ctx || !from) return;
    const to = point(e);
    ctx.strokeStyle = "#1f2937";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    last.current = to;
    dirty.current = true;
    if (!hasInk) setHasInk(true);
  }

  function end() {
    drawing.current = false;
    last.current = null;
  }

  function clearCanvas() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    dirty.current = false;
    setHasInk(false);
  }

  useImperativeHandle(ref, () => ({
    toDataURL: () =>
      dirty.current
        ? (canvasRef.current?.toDataURL("image/png") ?? null)
        : null,
    clear: clearCanvas,
    isEmpty: () => !dirty.current,
  }));

  return (
    <div className={className}>
      <canvas
        ref={canvasRef}
        width={600}
        height={height}
        style={{ height, touchAction: "none" }}
        className="w-full cursor-crosshair rounded-md border bg-white"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerLeave={end}
      />
      <div className="mt-1.5 flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          Sign above using your mouse or finger.
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={clearCanvas}
          disabled={!hasInk}
        >
          Clear
        </Button>
      </div>
    </div>
  );
});
