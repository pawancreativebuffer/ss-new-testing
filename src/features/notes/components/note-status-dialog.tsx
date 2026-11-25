"use client";

/**
 * Approve / reject a pending note (legacy `changeStatus`). Approve is a one-click confirm;
 * reject requires a reason (enforced server-side too).
 */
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

import { changeNoteStatusAction } from "../actions";
import type { NoteListItem } from "../types";

export function NoteStatusDialog({
  note,
  mode,
  open,
  onOpenChange,
  onDone,
}: {
  note: NoteListItem | null;
  mode: "approve" | "reject";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const isReject = mode === "reject";

  const [submit, isPending] = useOnce(async () => {
    if (!note) return;
    const res = await changeNoteStatusAction({
      id: note.id,
      status: isReject ? 2 : 1,
      reject_reason: isReject ? reason : null,
    });
    if (res.ok) {
      toast.success(isReject ? "Note rejected." : "Note approved.");
      setReason("");
      onOpenChange(false);
      onDone();
    } else {
      toast.error(res.error);
    }
  });

  if (!note) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isReject ? "Reject note?" : "Approve note?"}
          </DialogTitle>
          <DialogDescription>
            {isReject
              ? "Provide a reason — it is shared with the note's author."
              : `Approve the note for ${note.student_name ?? "this student"}. It becomes visible to the parents.`}
          </DialogDescription>
        </DialogHeader>

        {isReject ? (
          <div className="space-y-1.5">
            <Label htmlFor="reject-reason">Reason</Label>
            <Textarea
              id="reject-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why is this note being rejected?"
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
