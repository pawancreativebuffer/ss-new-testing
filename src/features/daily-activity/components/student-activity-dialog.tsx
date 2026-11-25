"use client";

/**
 * Per-student Daily Activity dialog (legacy `getDetail` / `getPendigMediaDetail` /
 * `getPendigNoteDetail`). Depending on `mode` it shows one student's:
 *  - `approved-media` / `approved-notes` — what was approved in the page's
 *    window (the day, or Monday to Sunday), read-only;
 *  - `media`   — pending posts, each Approve/Reject, plus "Approve All Media";
 *  - `notes`   — pending notes, each Approve/Reject, plus "Approve All Notes".
 *
 * Approve/reject reuse the Media/Notes actions; "Approve all" reuses the Daily-Activity bulk
 * actions. Reject captures a reason inline (required, matching the server validation). The
 * decisions are the office's — a teacher reads the same lists with no buttons on them.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCheck, Images, NotebookPen, X } from "lucide-react";
import { toast } from "sonner";

import { OFFICE_ROLES, type Role } from "@/config/constants";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, useOnce } from "@/shared/ui";
import { LoadingImage } from "@/shared/ui/loading-image";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";
import {
  changePostStatusAction,
  getStudentPostsAction,
  listFeedAction,
  type PostDetail,
  type PostMediaFile,
} from "@/features/media";
import {
  changeNoteStatusAction,
  listNotesAction,
  type NoteListItem,
} from "@/features/notes";

import {
  approveAllMediaAction,
  approveAllNotesAction,
  listStudentPendingNotesAction,
} from "../actions";
import type { ActivitySession, DailyActivityRow } from "../types";

export type StudentActivityMode =
  | "approved-media"
  | "approved-notes"
  | "media"
  | "notes";

/** `YYYY-MM-DD` of a local date. */
function isoDay(d: Date): string {
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** The days the list counted in, both ends included: the day, or Monday to Sunday. */
function windowDays(session: ActivitySession, date: string) {
  // No date means today, as it does on the server.
  const day = date || isoDay(new Date());
  if (session !== "Weekly") return { from: day, to: day };
  const anchor = new Date(`${day}T00:00:00`);
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() - ((anchor.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { from: isoDay(monday), to: isoDay(sunday) };
}

export function StudentActivityDialog({
  row,
  mode,
  session,
  date,
  open,
  onOpenChange,
  onDone,
}: {
  row: DailyActivityRow | null;
  mode: StudentActivityMode;
  /** The page's filter — what the two approved views are scoped to. */
  session: ActivitySession;
  date: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  /*
   * Seeing the queue is everybody's; deciding it is the office's.
   *
   * A teacher wrote the notes and sent the photographs, and both wait here —
   * they need the screen to know what is still outstanding on their room. What
   * they must not have is the answer about their own work, so the tick, the
   * cross and "approve all" simply are not drawn for them. The app has always
   * shown it this way.
   */
  const officeDecides = OFFICE_ROLES.includes(user?.role as Role);
  /* A written role decides with Admin here and Admin on what is decided —
     Media for posts, Notes for notes — since those are the actions run. */
  const decidesHere = useCan("daily_activity", "admin");
  const decidesMedia = useCan("media", "admin");
  const decidesNotes = useCan("notes", "admin");
  const canDecide =
    decidesHere === null
      ? officeDecides
      : decidesHere &&
        Boolean(
          mode === "media" || mode === "approved-media"
            ? decidesMedia
            : decidesNotes,
        );
  const [rejectTarget, setRejectTarget] = useState<{
    kind: "media" | "notes";
    id: number;
  } | null>(null);
  const [reason, setReason] = useState("");

  const kidId = row?.id ?? 0;
  const studentUserId = row?.student_user_id ?? 0;
  const wantPosts = mode === "approved-media" || mode === "media";
  const wantNotes = mode === "approved-notes" || mode === "notes";
  const approvedView = mode === "approved-media" || mode === "approved-notes";
  const { from, to } = windowDays(session, date);

  /*
   * What is on screen stays on screen while it is refetched.
   *
   * Coming back to the tab refetches both of these, and the dialog used to
   * replace its whole body with "Loading…" while they ran — so a half-typed
   * reason for rejecting a photograph was torn out from under the cursor and
   * the characters typed during the refetch went nowhere. The thread panel in
   * Messages already keeps the old answer for exactly this reason.
   */
  const postsQuery = useQuery({
    queryKey: ["daily-activity", "dialog", "posts", kidId, mode, from, to],
    /* The queue is every pending post; the approved view is the window's,
       which is all the row counted — every post the child ever had was slow
       to fetch and showed far more than the count beside the name. */
    queryFn: (): Promise<PostDetail[]> =>
      mode === "media"
        ? getStudentPostsAction(kidId)
        : listFeedAction({
            tab: "private",
            kid_id: kidId,
            from,
            to,
            page: 1,
            pageSize: 200,
          }).then((r) => r.items),
    enabled: open && wantPosts && kidId > 0,
    placeholderData: (previous) => previous,
  });
  const notesQuery = useQuery({
    queryKey: [
      "daily-activity",
      "dialog",
      "notes",
      studentUserId,
      mode,
      from,
      to,
    ],
    queryFn: () =>
      mode === "notes"
        ? listStudentPendingNotesAction({
            student_id: studentUserId,
            page: 1,
            pageSize: 200,
          }).then((r) => r.items)
        : listNotesAction({
            student_id: studentUserId,
            start_date: from,
            end_date: to,
            page: 1,
            pageSize: 200,
          }).then((r) => r.items),
    enabled: open && wantNotes && studentUserId > 0,
    placeholderData: (previous) => previous,
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: ["daily-activity", "dialog"],
    });
    onDone();
  };

  /* Each decision runs once; the four flags are read together so that, as
     before, no other decision on the dialog is pressable while one is in
     flight. The list is about to be rebuilt under the buttons. */
  const [approvePost, isApprovingPost] = useOnce(async (id: number) => {
    const res = await changePostStatusAction({ id, status: 1 });
    if (res.ok) {
      toast.success("Media approved.");
      await refresh();
    } else {
      toast.error(res.error);
    }
  });

  const [approveNote, isApprovingNote] = useOnce(async (id: number) => {
    const res = await changeNoteStatusAction({ id, status: 1 });
    if (res.ok) {
      toast.success("Note approved.");
      await refresh();
    } else {
      toast.error(res.error);
    }
  });

  const [submitReject, isRejecting] = useOnce(async () => {
    if (!rejectTarget || !reason.trim()) return;
    const res =
      rejectTarget.kind === "media"
        ? await changePostStatusAction({
            id: rejectTarget.id,
            status: 0,
            reason,
          })
        : await changeNoteStatusAction({
            id: rejectTarget.id,
            status: 2,
            reject_reason: reason,
          });
    if (res.ok) {
      toast.success(
        rejectTarget.kind === "media" ? "Media rejected." : "Note rejected.",
      );
      setRejectTarget(null);
      setReason("");
      await refresh();
    } else {
      toast.error(res.error);
    }
  });

  const [approveAll, isApprovingAll] = useOnce(async () => {
    const res =
      mode === "media"
        ? await approveAllMediaAction(kidId)
        : await approveAllNotesAction(studentUserId);
    if (res.ok) {
      toast.success(
        mode === "media" ? "All media approved." : "All notes approved.",
      );
      onOpenChange(false);
      await refresh();
    } else {
      toast.error(res.error);
    }
  });

  const isPending =
    isApprovingPost || isApprovingNote || isRejecting || isApprovingAll;

  if (!row) return null;

  const posts: PostDetail[] = (postsQuery.data ?? []).filter((p) =>
    mode === "media" ? p.status === null : p.status === 1,
  );
  const notes: NoteListItem[] = (notesQuery.data ?? []).filter((n) =>
    mode === "notes" ? n.status === null : n.status === 1,
  );

  /* The first load is what the body waits for; a refetch happens underneath
     whatever is already there. */
  const isLoading = postsQuery.isLoading || notesQuery.isLoading;
  const nothing = posts.length === 0 && notes.length === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{row.name ?? "Student"}</DialogTitle>
          <DialogDescription>
            {approvedView ? "Approved activity" : "Waiting for approval"}
            {row.room_name ? ` · ${row.room_name}` : ""}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Loading…
          </p>
        ) : nothing ? (
          <EmptyState
            title={approvedView ? "Nothing yet" : "Nothing to approve"}
            description={
              approvedView
                ? "Nothing has been approved for this student in this period."
                : "This student has nothing waiting for review."
            }
          />
        ) : (
          <div className="space-y-4">
            {wantPosts && posts.length > 0 ? (
              <section className="space-y-2.5">
                <h4 className="flex items-center gap-1.5 text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
                  <Images className="size-3.5 text-info-foreground" />
                  Media
                </h4>
                {posts.map((p) => (
                  <div
                    key={`post-${p.id}`}
                    className="rounded-chip border border-border p-3.5 text-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="line-clamp-2">
                          {p.description ?? "Untitled post"}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          <Badge variant="secondary" className="mr-2">
                            {p.media_count} media
                          </Badge>
                          {p.created_at ?? ""}
                        </p>
                      </div>
                      {mode === "media" && canDecide ? (
                        <ItemActions
                          onApprove={() => approvePost(p.id)}
                          onReject={() =>
                            setRejectTarget({ kind: "media", id: p.id })
                          }
                          disabled={isPending}
                        />
                      ) : null}
                    </div>
                    <PostMediaFiles files={p.medias} />
                    {rejectTarget?.kind === "media" &&
                    rejectTarget.id === p.id ? (
                      <RejectRow
                        reason={reason}
                        setReason={setReason}
                        onCancel={() => setRejectTarget(null)}
                        onConfirm={submitReject}
                        disabled={isPending}
                      />
                    ) : null}
                  </div>
                ))}
              </section>
            ) : null}

            {wantNotes && notes.length > 0 ? (
              <section className="space-y-2.5">
                <h4 className="flex items-center gap-1.5 text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
                  <NotebookPen className="size-3.5 text-warning-foreground" />
                  Notes
                </h4>
                {notes.map((n) => (
                  <div
                    key={`note-${n.id}`}
                    className="rounded-chip border border-border p-3.5 text-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium">
                          {n.title ?? "Untitled note"}
                        </p>
                        {n.description ? (
                          <p className="line-clamp-2 text-muted-foreground">
                            {n.description}
                          </p>
                        ) : null}
                        <p className="mt-1 text-xs text-muted-foreground">
                          {n.note_date ?? ""}
                        </p>
                      </div>
                      {mode === "notes" && canDecide ? (
                        <ItemActions
                          onApprove={() => approveNote(n.id)}
                          onReject={() =>
                            setRejectTarget({ kind: "notes", id: n.id })
                          }
                          disabled={isPending}
                        />
                      ) : null}
                    </div>
                    {rejectTarget?.kind === "notes" &&
                    rejectTarget.id === n.id ? (
                      <RejectRow
                        reason={reason}
                        setReason={setReason}
                        onCancel={() => setRejectTarget(null)}
                        onConfirm={submitReject}
                        disabled={isPending}
                      />
                    ) : null}
                  </div>
                ))}
              </section>
            ) : null}
          </div>
        )}

        {!approvedView && canDecide && !nothing ? (
          <DialogFooter>
            <Button
              type="button"
              variant="soft-success"
              className="w-full"
              onClick={approveAll}
              disabled={isPending}
            >
              <CheckCheck className="size-4" />{" "}
              {mode === "media" ? "Approve all media" : "Approve all notes"}
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Best-effort video detection from the file name/url extension. */
function isVideo(url: string | null, name: string | null): boolean {
  const s = `${url ?? ""} ${name ?? ""}`.toLowerCase();
  return /\.(mp4|mov|webm|m4v|avi|mkv|ogg)(\?|#|$|\s)/.test(s);
}

/** Best-effort image detection from the file name/url extension. */
function isImage(url: string | null, name: string | null): boolean {
  const s = `${url ?? ""} ${name ?? ""}`.toLowerCase();
  return /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif)(\?|#|$|\s)/.test(s);
}

/**
 * Render a post's media files inline — images, video, or a link for PDFs/other files.
 * No comments (Daily Activity is a review surface, not the full gallery).
 */
function PostMediaFiles({ files }: { files: PostMediaFile[] }) {
  const usable = files.filter((f) => f.url);
  if (usable.length === 0) return null;
  return (
    <div className="mt-2 grid gap-2">
      {usable.map((m) =>
        isImage(m.url, m.name) ? (
          <LoadingImage
            key={m.id}
            src={m.url as string}
            alt={m.name ?? "media"}
            fit="natural"
            className="w-full rounded-chip border border-border"
          />
        ) : isVideo(m.url, m.name) ? (
          <video
            key={m.id}
            src={m.url as string}
            controls
            className="w-full rounded-chip border border-border"
          />
        ) : (
          <a
            key={m.id}
            href={m.url as string}
            target="_blank"
            rel="noopener noreferrer"
            className="truncate rounded-md border bg-muted/40 px-3 py-2 text-sm text-primary hover:underline"
          >
            {m.name ?? "View file"}
          </a>
        ),
      )}
    </div>
  );
}

function ItemActions({
  onApprove,
  onReject,
  disabled,
}: {
  onApprove: () => void;
  onReject: () => void;
  disabled: boolean;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Button
        variant="soft-success"
        size="icon"
        className="size-8 rounded-chip"
        title="Approve"
        onClick={onApprove}
        disabled={disabled}
      >
        <Check className="size-4" />
      </Button>
      <Button
        variant="soft-danger"
        size="icon"
        className="size-8 rounded-chip"
        title="Reject"
        onClick={onReject}
        disabled={disabled}
      >
        <X className="size-4" />
      </Button>
    </div>
  );
}

function RejectRow({
  reason,
  setReason,
  onCancel,
  onConfirm,
  disabled,
}: {
  reason: string;
  setReason: (v: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
  disabled: boolean;
}) {
  return (
    <div className="mt-2 space-y-2 border-t pt-2">
      <Textarea
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Reason for rejection (required)"
        rows={2}
      />
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onCancel}
          disabled={disabled}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={onConfirm}
          disabled={disabled || !reason.trim()}
        >
          Reject
        </Button>
      </div>
    </div>
  );
}
