"use client";

/**
 * "Who can see this?" — the one fact that makes a school's wall different from
 * anybody else's.
 *
 * A photograph of a child is either the whole school's or one family's, and
 * that is never left to be guessed at: the badge says which, and hovering (or
 * tapping, on a touch screen) says it in full. The sentence comes from the
 * server (`visibility_note`), so what a parent reads here is the rule the API
 * actually enforces rather than a second version written in the browser.
 */
import { Globe2, Lock } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import type { FeedPost } from "../types";

export function PostVisibilityBadge({ post }: { post: FeedPost }) {
  const isPublic = post.visibility === "public";

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={
              isPublic
                ? "Public post. Who can see this?"
                : "Private post. Who can see this?"
            }
            className={cn(
              "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[12px] font-bold tracking-wide",
              isPublic
                ? "border-success bg-success-soft text-success-foreground"
                : "border-danger bg-danger-soft text-danger-foreground",
            )}
          >
            {isPublic ? (
              <Globe2 className="size-3" />
            ) : (
              <Lock className="size-3" />
            )}
            {isPublic ? "PUBLIC" : "PRIVATE"}
          </button>
        }
      />
      <TooltipContent className="max-w-xs text-xs leading-5">
        {post.visibility_note}
      </TooltipContent>
    </Tooltip>
  );
}
