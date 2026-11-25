"use client";

import { useState } from "react";
import { ImageOff } from "lucide-react";

import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * A picture, with something honest in its place until it arrives.
 *
 * Photographs here come from S3 over whatever connection the person has, and
 * the space they will fill has to hold still while they do. What was there
 * before was an empty box or a tinted one: a slow photograph and a broken one
 * looked exactly alike, and the layout jumped when the picture landed.
 *
 * A pulsing block while it loads, a broken-picture mark if it never comes. The
 * block sits over the image rather than replacing it, so the shape is the same
 * throughout.
 *
 * Deliberately a plain `<img>`: these are presigned S3 URLs, signed per
 * request, and Next's optimiser would cache one that expires.
 */
export function LoadingImage({
  src,
  alt,
  className,
  imageClassName,
  onFailed,
  fit = "fill",
}: {
  src: string | null | undefined;
  alt: string;
  /** The box: its size, its corners, anything that shapes the space. */
  className?: string;
  /** How the picture sits inside that box — `object-cover` by default. */
  imageClassName?: string;
  /** Told once, when the picture turns out not to be there. */
  onFailed?: () => void;
  /**
   * How the box is sized.
   *
   * `fill` is a box of your own making that the picture fills — a thumbnail, a
   * square. `natural` lets the picture set its own height, which is right for a
   * photograph shown whole; while it loads the box is held open so the block
   * has somewhere to be, and it lets go the moment the picture lands.
   */
  fit?: "fill" | "natural";
}) {
  /*
   * A new picture is a new wait; the last one's outcome says nothing about it.
   *
   * Keyed on the source rather than reset from an effect, so the state is right
   * on the first render after it changes instead of one render later — and
   * nothing has to be set during a render pass.
   */
  const [state, setState] = useState({
    src,
    isLoading: Boolean(src),
    failed: false,
  });
  if (state.src !== src) {
    setState({ src, isLoading: Boolean(src), failed: false });
  }
  const { isLoading, failed } = state;
  const settle = (next: { isLoading: boolean; failed: boolean }) =>
    setState((current) => ({ ...current, ...next }));

  const natural = fit === "natural";
  return (
    <div
      className={cn(
        "relative overflow-hidden",
        // A box with nothing in it yet still has to be a box.
        natural ? (isLoading || failed ? "min-h-40 bg-muted" : "") : "bg-muted",
        className,
      )}
    >
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- S3 presigned URLs are signed per request; the image optimizer would cache a URL that expires.
        <img
          src={src}
          alt={alt}
          className={cn(
            natural ? "h-auto w-full object-contain" : "size-full object-cover",
            imageClassName,
          )}
          onLoad={() => settle({ isLoading: false, failed: false })}
          onError={() => {
            settle({ isLoading: false, failed: true });
            onFailed?.();
          }}
        />
      ) : null}

      {src && !failed && isLoading ? (
        <Skeleton className="absolute inset-0 rounded-none" />
      ) : null}

      {!src || failed ? (
        <div className="absolute inset-0 flex items-center justify-center">
          <ImageOff className="size-4 text-muted-foreground" />
        </div>
      ) : null}
    </div>
  );
}
