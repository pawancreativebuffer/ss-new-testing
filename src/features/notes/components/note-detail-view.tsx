"use client";

/**
 * One note, as the app shows it.
 *
 * Who wrote it and when, then the note itself, then the attachment. A like is
 * how a family says they have read it — the only reply a note has, so it sits
 * with the writer's name rather than among the facts.
 *
 * Only an admin decides, and only while the note is still waiting: once it is
 * approved the family can see it, and once it is sent back the reason belongs
 * to what was written.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText, Heart, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { ROLE } from "@/config/constants";
import { formatDate, getInitials } from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge, useOnce, type StatusTone } from "@/shared/ui";

import { changeNoteStatusAction, toggleNoteLikeAction } from "../actions";
import { NOTE_STATUS, type NoteDetail } from "../types";

export function NoteDetailView({
  note,
  /**
   * Called once a decision is saved, when the note is being read in a panel the
   * list opened itself rather than on the note's own route.
   *
   * A decision does not end the reading: the office approves a note and stays
   * on it. So this is not a way out — it is how the panel and the list behind
   * it are told to ask again, which is the part that was missing. `router
   * .refresh()` is the same instruction for the note's own route, which is
   * rendered on the server.
   */
  onDecided,
}: {
  note: NoteDetail;
  onDecided?: () => void;
}) {
  const { user } = useAuth();
  const router = useRouter();
  /* Approving: the office, or a written role with Admin on Notes. */
  const isAdmin = useCan("notes", "admin") ?? user?.role === ROLE.SCHOOL_ADMIN;
  const isPending = note.status == null;

  /* The heart answers the click, not the round trip.
     Waiting for the server to say what it already knows left the heart cold
     after a like — and a second click then sent "like" again instead of
     "unlike", so the two cancelled out and nothing was ever saved. */
  const [liked, setLiked] = useState(note.is_liked);
  const [likes, setLikes] = useState(note.like_count);

  const [isRejecting, setIsRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [isLiking, startLike] = useTransition();

  const tone: StatusTone =
    note.status === NOTE_STATUS.APPROVED
      ? "success"
      : note.status === NOTE_STATUS.REJECTED
        ? "danger"
        : "warning";

  const [decide, isDeciding] = useOnce(async (status: number) => {
    if (status === NOTE_STATUS.REJECTED && !reason.trim()) {
      setReasonError("A reason is required");
      return;
    }
    setReasonError(null);
    const res = await changeNoteStatusAction({
      id: note.id,
      status,
      reject_reason: status === NOTE_STATUS.REJECTED ? reason.trim() : null,
    });
    if (res.ok) {
      toast.success(
        status === NOTE_STATUS.APPROVED ? "Note approved." : "Note sent back.",
      );
      setIsRejecting(false);
      setReason("");
      /* Both, always: the route's own copy comes from the server and the
         panel's from the cache, and a note can be read through either. */
      router.refresh();
      onDecided?.();
    } else {
      toast.error(res.error);
    }
  });

  const onLike = () => {
    const next = !liked;
    setLiked(next);
    setLikes((n) => Math.max(0, n + (next ? 1 : -1)));
    startLike(async () => {
      const res = await toggleNoteLikeAction(note.id, next);
      if (res.ok) {
        /* Settle on what the server actually holds — several fast taps all
           answer, and only the last of them is the truth. */
        setLiked(res.liked);
        setLikes(res.like_count);
        router.refresh();
      } else {
        setLiked(!next);
        setLikes((n) => Math.max(0, n + (next ? -1 : 1)));
        toast.error(res.error);
      }
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={tone}>{note.status_label}</StatusBadge>
      </div>

      {/* Who wrote it, when — and the family's one reply. */}
      <div className="flex items-center gap-3">
        <Avatar className="size-9">
          {note.created_by_image_url ? (
            <AvatarImage
              src={note.created_by_image_url}
              alt={note.created_by_name ?? ""}
            />
          ) : null}
          <AvatarFallback className="text-xs">
            {getInitials(note.created_by_name)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-bold">
            {note.created_by_name ?? "Staff"}
          </p>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            {note.note_date ? formatDate(note.note_date) : "—"}
            {note.note_time ? ` · ${formatTimeLabel(note.note_time)}` : ""}
          </p>
        </div>
        <Button
          variant={liked ? "soft-danger" : "ghost"}
          size="sm"
          onClick={onLike}
          disabled={isLiking}
          aria-label={liked ? "Unlike" : "Like"}
        >
          <Heart className={cn("size-4", liked && "fill-current")} />
          {likes}
        </Button>
      </div>

      <p className="text-sm leading-6 whitespace-pre-wrap">
        {note.description ?? "No note was written."}
      </p>

      {note.file_url ? (
        <Button
          variant="soft-danger"
          className="w-full"
          render={<a href={note.file_url} target="_blank" rel="noreferrer" />}
        >
          <FileText className="size-4" />
          Open attachment
        </Button>
      ) : null}

      {note.status === NOTE_STATUS.REJECTED ? (
        <div className="rounded-control bg-danger-soft px-4 py-3.5">
          <p className="mb-1 text-[12px] font-bold tracking-wide text-danger-foreground uppercase">
            Sent back because
          </p>
          <p className="text-[14px] text-danger-foreground">
            {note.reject_reason ?? "No reason was given."}
          </p>
        </div>
      ) : null}

      {isAdmin && isPending ? (
        isRejecting ? (
          <div className="space-y-2">
            <div className="space-y-1.5">
              <Label htmlFor="reject_reason">
                Reason for sending it back{" "}
                <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id="reject_reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="What needs to change"
                aria-invalid={!!reasonError}
              />
              {reasonError ? (
                <p className="text-xs text-destructive">{reasonError}</p>
              ) : null}
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setIsRejecting(false);
                  setReasonError(null);
                }}
                disabled={isDeciding}
              >
                Cancel
              </Button>
              <Button
                variant="soft-danger"
                className="flex-1"
                onClick={() => decide(NOTE_STATUS.REJECTED)}
                disabled={isDeciding}
              >
                {isDeciding ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : null}
                Reject
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button
              variant="soft-danger"
              className="flex-1"
              onClick={() => setIsRejecting(true)}
            >
              Reject
            </Button>
            <Button
              variant="soft-success"
              className="flex-1"
              onClick={() => decide(NOTE_STATUS.APPROVED)}
              disabled={isDeciding}
            >
              {isDeciding ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : null}
              Approve
            </Button>
          </div>
        )
      ) : null}
    </div>
  );
}
