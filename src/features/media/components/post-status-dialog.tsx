"use client";

/** Approve / reject a pending post (legacy DailyActivity `approveRecjectMedia`). */
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOnce } from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { changePostStatusAction } from "../actions";
import type { PostListItem } from "../types";

export function PostStatusDialog({
  post,
  mode,
  open,
  onOpenChange,
  onDone,
}: {
  post: PostListItem | null;
  mode: "approve" | "reject";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const isReject = mode === "reject";

  const [submit, isPending] = useOnce(async () => {
    if (!post) return;
    const res = await changePostStatusAction({
      id: post.id,
      status: isReject ? 0 : 1,
      reason: isReject ? reason : null,
    });
    if (res.ok) {
      toast.success(isReject ? "Post rejected." : "Post approved.");
      setReason("");
      onOpenChange(false);
      onDone();
    } else {
      toast.error(res.error);
    }
  });

  if (!post) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isReject ? "Reject post?" : "Approve post?"}
          </DialogTitle>
          <DialogDescription>
            {isReject
              ? "Provide a reason — it is shared with the uploader."
              : `Approve this post for ${post.student_name ?? "the student"}. It becomes visible to parents.`}
          </DialogDescription>
        </DialogHeader>
        {isReject ? (
          <div className="space-y-1.5">
            <Label htmlFor="post-reject-reason">Reason</Label>
            <Textarea
              id="post-reject-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
            />
          </div>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={isReject ? "destructive" : "default"}
            onClick={submit}
            disabled={isPending || (isReject && !reason.trim())}
          >
            {isPending ? "Saving…" : isReject ? "Reject" : "Approve"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
