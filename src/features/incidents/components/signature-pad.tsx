"use client";

/**
 * Minimal canvas-based signature pad (no third-party lib). Captures mouse/touch strokes and
 * exposes the drawing as a PNG `File` via the `value`/`onChange` contract so it can be sent
 * in a `FormData` upload (legacy stored signatures as PNG/JPG files, not base64/BLOB).
 *
 * Controlled by a ref-free imperative handle is avoided; instead the parent gets the File
 * through `onChange` whenever a stroke ends (and `null` when cleared).
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

interface SignaturePadProps {
  label?: string;
  /** Base filename (without extension) for the produced File. */
  fileName?: string;
  onChange: (file: File | null) => void;
  className?: string;
}

export function SignaturePad({
  label = "Signature",
  fileName = "signature",
  onChange,
  className,
}: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const dirtyRef = useRef(false);
  const [hasInk, setHasInk] = useState(false);

  // Prepare the backing store + drawing context once mounted.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // Match backing store to CSS size for crisp lines.
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = rect.width * ratio;
    canvas.height = rect.height * ratio;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111827";
  }, []);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const { x, y } = pos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const { x, y } = pos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    dirtyRef.current = true;
    if (!hasInk) setHasInk(true);
  };

  const emit = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !dirtyRef.current) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      onChange(new File([blob], `${fileName}.png`, { type: "image/png" }));
    }, "image/png");
  }, [fileName, onChange]);

  const end = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    emit();
  };

  const clear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    dirtyRef.current = false;
    setHasInk(false);
    onChange(null);
  };

  return (
    <div className={className}>
      {label ? <Label className="mb-1.5 block">{label}</Label> : null}
      <div className="rounded-control border border-border bg-card">
        <canvas
          ref={canvasRef}
          className="h-40 w-full touch-none rounded-control"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerLeave={end}
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          {hasInk ? "Signed" : "Draw your signature above"}
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={clear}>
          Clear
        </Button>
      </div>
    </div>
  );
}
