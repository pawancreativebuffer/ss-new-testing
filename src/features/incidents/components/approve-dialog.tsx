"use client";

/**
 * Approve-incident dialog — captures the admin's signature (PNG via SignaturePad) and posts
 * it to `approveIncidentAction`, which sets status=1 + admin_sign_file (PHASE_5_PLAN §5b).
 * Controlled by the parent (`open` / `onOpenChange`), matching the rooms-table dialog style.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { uploadFailure, uploadToS3 } from "@/lib/upload";
import { Button } from "@/components/ui/button";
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

import { approveIncidentAction } from "../actions";
import { SignaturePad } from "./signature-pad";

export function ApproveDialog({
  incidentId,
  open,
  onOpenChange,
  onApproved,
}: {
  incidentId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApproved?: () => void;
}) {
  const router = useRouter();
  const [signature, setSignature] = useState<File | null>(null);

  const [signError, setSignError] = useState("");

  const [onApprove, isPending] = useOnce(async () => {
    if (!signature) {
      setSignError("Sign before approving.");
      return;
    }
    setSignError("");
    const fd = new FormData();
    fd.append("incident_id", String(incidentId));
    /* A signature that never reached the bucket used to be caught by nobody,
       leaving the panel spinning over an approval that had not happened. */
    try {
      fd.append(
        "approval_signature_key",
        await uploadToS3(signature, {
          category: "incidents",
          scope: incidentId,
        }),
      );
    } catch (uploadError) {
      const why = uploadFailure(uploadError);
      setSignError(why);
      toast.error(why);
      return;
    }
    const res = await approveIncidentAction(fd);
    if (res.ok) {
      toast.success("Incident approved.");
      onOpenChange(false);
      onApproved?.();
      router.refresh();
    } else {
      toast.error(res.error);
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Approve incident</DialogTitle>
          <DialogDescription>
            Sign below to approve this incident report. This marks it as
            Approved.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <SignaturePad
            label="Admin Signature"
            fileName="admin-sign"
            onChange={setSignature}
          />
          <FieldError>{signError}</FieldError>
        </div>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button onClick={onApprove} disabled={isPending}>
            {isPending ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : null}
            Approve
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
