"use client";

/**
 * The post being sent, standing where it will stand.
 *
 * Sending used to happen inside the dialog: the form stayed open with a button
 * spinning on it, and the wall being posted to was hidden behind until the last
 * byte landed. A photograph sent in a chat has never worked that way — it
 * appears in the thread at once and fills in as it goes — and a post has no
 * reason to be different. The dialog closes on the press and this stands at the
 * top of the wall: the chosen picture, dimmed, with how far it has got written
 * across it. The real card takes its place when the server answers.
 */
import { RotateCw, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useOnce } from "@/shared/ui";

export function UploadingPostCard({
  previewUrl,
  isVideo = false,
  by,
  caption,
  progress,
  error,
  onRetry,
  onDismiss,
  needsApproval = true,
}: {
  /** The browser's own copy of the first file — what the person is looking at. */
  previewUrl: string | null;
  isVideo?: boolean;
  by: string | null;
  caption: string | null;
  /** 0 → 1 while it is going up. */
  progress: number | null;
  error?: string | null;
  /* Retrying sends the photographs again; the card waits for it so the
     button can stop offering. */
  onRetry?: () => void | Promise<void>;
  onDismiss?: () => void;
  /* Whether this post waits for the office. The office's own posts go up
     straight away, so telling an admin that "a school admin approves this"
     about their own post was simply untrue. */
  needsApproval?: boolean;
}) {
  const percent = progress == null ? null : Math.round(progress * 100);
  const [retry, isRetrying] = useOnce(() => onRetry?.());

  return (
    <article className="overflow-hidden rounded-card-sm border border-border bg-card shadow-card">
      <header className="flex items-center gap-2 px-4 py-3">
        <div className="size-9 rounded-full bg-muted" aria-hidden />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{by ?? "You"}</p>
          <p className="text-xs text-muted-foreground">
            {error ? "Not sent" : "Sending…"}
          </p>
        </div>
        {error && onDismiss ? (
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto size-8"
            aria-label="Remove this post"
            onClick={onDismiss}
          >
            <X className="size-4" />
          </Button>
        ) : null}
      </header>

      <div className="relative aspect-square w-full bg-muted">
        {previewUrl && !isVideo ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local object URL, never optimised
          <img src={previewUrl} alt="" className="size-full object-cover" />
        ) : null}

        {/* The picture dimmed, with how far it has got across it. */}
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/45 px-10 text-center">
          {error ? (
            <>
              <p className="text-sm text-white">{error}</p>
              {onRetry ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={retry}
                  disabled={isRetrying}
                >
                  <RotateCw className="size-4" />
                  Try again
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <p className="text-base font-bold text-white">
                {percent == null ? "Sending…" : `${percent}%`}
              </p>
              <div className="h-1 w-36 overflow-hidden rounded-full bg-white/35">
                <div
                  className="h-full bg-white transition-[width]"
                  style={{ width: `${Math.max(4, percent ?? 8)}%` }}
                />
              </div>
            </>
          )}
        </div>
      </div>

      {caption?.trim() ? (
        <p className="px-4 pt-3 text-sm">{caption.trim()}</p>
      ) : null}
      {needsApproval ? (
        <p className="px-4 py-3 text-xs text-warning-foreground">
          A school admin approves this before the family sees it.
        </p>
      ) : null}
    </article>
  );
}
