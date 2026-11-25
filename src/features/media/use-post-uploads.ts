"use client";

/**
 * The posts on their way up.
 *
 * Held here rather than in the query cache: they are not the server's posts
 * yet. Each one carries its own progress, and when it lands it is dropped and
 * the feed is asked again, so the real card takes its place. A failure stays on
 * screen with a way to try again — a photograph that vanished silently is the
 * one thing nobody can act on.
 */
import { useCallback, useRef, useState } from "react";

import { uploadToS3 } from "@/lib/upload";

import { createPostAction, uploadMediaAction } from "./actions";

export interface PostDraft {
  studentId?: number;
  description: string;
  files: File[];
}

export interface PostUpload {
  id: string;
  draft: PostDraft;
  previewUrl: string | null;
  progress: number | null;
  error: string | null;
}

export function usePostUploads(onDone: () => void | Promise<void>) {
  const [uploads, setUploads] = useState<PostUpload[]>([]);
  const seq = useRef(0);

  const patch = useCallback((id: string, next: Partial<PostUpload>) => {
    setUploads((current) =>
      current.map((u) => (u.id === id ? { ...u, ...next } : u)),
    );
  }, []);

  const run = useCallback(
    async (upload: PostUpload) => {
      patch(upload.id, { error: null, progress: null });
      const { draft } = upload;
      try {
        const ids: number[] = [];
        for (const [index, file] of draft.files.entries()) {
          const key = await uploadToS3(file, {
            category: "media",
            onProgress: (fraction) =>
              patch(upload.id, {
                progress:
                  (index + Math.max(0, Math.min(1, fraction))) /
                  draft.files.length,
              }),
          });
          const fd = new FormData();
          if (draft.studentId) fd.set("student_id", String(draft.studentId));
          fd.set("file_key", key);
          const saved = await uploadMediaAction(fd);
          /* The server's own reason, when it gives one. Only counting what came
             back turned "Choose a student." into "That upload did not finish",
             which sent the office looking at their connection. */
          if (!saved.ok) throw new Error(saved.error);
          if (saved.id) ids.push(saved.id);
        }
        if (ids.length === 0)
          throw new Error("That upload did not finish. Please try again.");

        const res = await createPostAction({
          ...(draft.studentId ? { student_id: draft.studentId } : {}),
          description: draft.description || null,
          ids,
        });
        if (!res.ok) throw new Error(res.error);

        setUploads((current) => current.filter((u) => u.id !== upload.id));
        if (upload.previewUrl) URL.revokeObjectURL(upload.previewUrl);
        await onDone();
      } catch (err) {
        patch(upload.id, {
          progress: null,
          error:
            err instanceof Error
              ? err.message
              : "It could not be sent. Please try again.",
        });
      }
    },
    [onDone, patch],
  );

  const start = useCallback(
    (draft: PostDraft) => {
      seq.current += 1;
      const first = draft.files[0];
      const upload: PostUpload = {
        id: `up-${Date.now()}-${seq.current}`,
        draft,
        previewUrl:
          first && first.type.startsWith("image")
            ? URL.createObjectURL(first)
            : null,
        progress: null,
        error: null,
      };
      setUploads((current) => [upload, ...current]);
      void run(upload);
    },
    [run],
  );

  /* Handed back rather than fired and forgotten, so the card that offered the
     retry can wait on it and stop offering it twice. */
  const retry = useCallback((upload: PostUpload) => run(upload), [run]);

  const dismiss = useCallback((id: string) => {
    setUploads((current) => {
      const found = current.find((u) => u.id === id);
      if (found?.previewUrl) URL.revokeObjectURL(found.previewUrl);
      return current.filter((u) => u.id !== id);
    });
  }, []);

  return { uploads, start, retry, dismiss };
}
