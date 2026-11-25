"use client";

/**
 * Decline-incident dialog — collects a rejection reason (required, max 255) and posts it to
 * `declineIncidentAction`, which sets status=2 + rejection_reason (PHASE_5_PLAN §5b).
 * Controlled by the parent (`open` / `onOpenChange`).
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, useOnce } from "@/shared/ui";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { declineIncidentAction } from "../actions";

export function DeclineDialog({
  incidentId,
  open,
  onOpenChange,
  onDeclined,
}: {
  incidentId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeclined?: () => void;
}) {
  const router = useRouter();
  const [reason, setReason] = useState("");

  const [reasonError, setReasonError] = useState("");

  const [onDecline, isPending] = useOnce(async () => {
    if (!reason.trim()) {
      setReasonError("Say why it is being rejected.");
      return;
    }
    setReasonError("");
    const fd = new FormData();
    fd.append("incident_id", String(incidentId));
    fd.append("rejection_reason", reason.trim());
    const res = await declineIncidentAction(fd);
    if (res.ok) {
      toast.success("Incident declined.");
      onOpenChange(false);
      setReason("");
      onDeclined?.();
      router.refresh();
    } else {
      toast.error(res.error);
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Decline incident</DialogTitle>
          <DialogDescription>
            Provide a reason for rejecting this incident report.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="rejection_reason">
            Rejection Reason <span className="text-destructive">*</span>
          </Label>
          <Textarea
            id="rejection_reason"
            rows={3}
            maxLength={255}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={!!reasonError}
          />
          <FieldError>{reasonError}</FieldError>
        </div>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button
            variant="destructive"
            onClick={onDecline}
            disabled={isPending}
          >
            {isPending ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : null}
            Decline
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
