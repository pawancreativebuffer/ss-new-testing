"use client";

/**
 * One photo or one video on the wall.
 *
 * A video plays where it lies, the way a wall of them does everywhere else: it
 * starts when it scrolls into view and stops the moment it leaves, so a page of
 * ten clips never has ten of them running. It starts silent — a browser tab
 * that suddenly talks is a tab that gets closed — and the speaker button is how
 * the sound is asked for.
 *
 * Until the file has arrived its space is held by a skeleton, so the card never
 * changes height under the reader's eyes.
 */
import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";

import { isVideoFile } from "@/lib/media";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

export function PostMedia({
  url,
  name,
  className,
  onUnreachable,
}: {
  url: string;
  name: string | null;
  className?: string;
  /**
   * The file would not load — almost always a link that has outlived its
   * signature rather than a file that has gone.
   *
   * A photograph is read from S3 through a link signed for an hour. A wall left
   * open longer than that holds links that have since expired, and the picture
   * breaks where it stands the next time the browser needs to fetch it. The
   * page asks the server for fresh ones instead of leaving a grey box.
   */
  onUnreachable?: () => void;
}) {
  const isVideo = isVideoFile(name ?? url) || isVideoFile(url);
  const [isLoading, setIsLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [muted, setMuted] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);

  /*
   * Play only while it is on screen.
   *
   * The observer is the browser's own answer to "is this visible" — no scroll
   * handler, no timer, and it keeps working inside the dialog the card can be
   * opened in.
   */
  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void element.play().catch(() => {});
        else element.pause();
      },
      { threshold: 0.5 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  if (failed) {
    return (
      <div
        className={cn(
          "flex aspect-square w-full items-center justify-center bg-muted text-xs text-muted-foreground",
          className,
        )}
      >
        This file could not be loaded
      </div>
    );
  }

  return (
    <div className={cn("relative aspect-square w-full bg-muted", className)}>
      {isVideo ? (
        <video
          ref={videoRef}
          src={url}
          className="size-full object-cover"
          muted={muted}
          loop
          playsInline
          preload="metadata"
          onLoadedData={() => setIsLoading(false)}
          onError={() => {
            setIsLoading(false);
            setFailed(true);
            onUnreachable?.();
          }}
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- S3 presigned URLs are signed per request; the image optimizer would cache a URL that expires.
        <img
          src={url}
          alt={name ?? "Post media"}
          className="size-full object-cover"
          onLoad={() => setIsLoading(false)}
          onError={() => {
            setIsLoading(false);
            setFailed(true);
            onUnreachable?.();
          }}
        />
      )}

      {isLoading ? (
        <Skeleton className="absolute inset-0 rounded-none" />
      ) : null}

      {isVideo && !isLoading ? (
        <button
          type="button"
          onClick={() => setMuted((current) => !current)}
          aria-label={muted ? "Turn sound on" : "Turn sound off"}
          className="absolute right-3 bottom-3 rounded-md bg-black/55 p-2 text-white transition hover:bg-black/70"
        >
          {muted ? (
            <VolumeX className="size-4" />
          ) : (
            <Volume2 className="size-4" />
          )}
        </button>
      ) : null}
    </div>
  );
}
