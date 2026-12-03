"use client";

/**
 * What is waiting: notes, media, incidents — one block each.
 *
 * The dashboard used to end in four panels of different kinds, and the queue a
 * school admin actually works from was one tab inside one of them. These are
 * the three piles that need a decision, each with how many there are beside its
 * name, and the way through to the whole list at the foot of the block.
 */
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ChevronRight,
  FileText,
  Image as ImageIcon,
  Inbox,
  type LucideIcon,
} from "lucide-react";

import { OFFICE_ROLES, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { formatDate, formatDateTime, formatRelative } from "@/lib/format";
import { isVideoFile } from "@/lib/media";
import { cn } from "@/lib/utils";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { LoadingImage } from "@/shared/ui/loading-image";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";
import { INCIDENT_STATUS } from "@/features/incidents/types";
import { changePostStatusAction } from "@/features/media/actions";
import { changeNoteStatusAction } from "@/features/notes/actions";

import type { ApprovalItem, DashboardIncidentItem } from "../types";

/** As many rows as the block can hold before it stops being a summary. */
const VISIBLE_ROWS = 5;

/** The badge on an incident row — approved, turned down, or still waiting. */
function incidentTone(status: number): "success" | "danger" | "warning" {
  if (status === 1) return "success";
  if (status === 2) return "danger";
  return "warning";
}

/** One row: what it is, who it is about, and where it stands. */
function Row({
  icon: Icon,
  tone,
  title,
  subtitle,
  badge,
  badgeTone,
  onOpen,
}: {
  icon: LucideIcon;
  tone: string;
  title: string;
  subtitle: string;
  badge: string;
  badgeTone: "success" | "danger" | "warning";
  /** Opens the thing itself in the panel — a row is a way in, not a notice. */
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-2.5 py-2.5 text-left outline-none first:pt-0 last:pb-0 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-card-sm",
          tone,
        )}
      >
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-bold text-foreground">
          {title}
        </span>
        {subtitle ? (
          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
            {subtitle}
          </span>
        ) : null}
      </span>
      <Badge variant={badgeTone} className="shrink-0">
        {badge}
      </Badge>
    </button>
  );
}

/** Shared block chrome: name, count beside it, rows, and the way through. */
function PendingBlock({
  title,
  count,
  viewAllHref,
  viewAllLabel,
  emptyIcon: EmptyIcon,
  emptyTitle,
  emptyHint,
  children,
}: {
  title: string;
  count: number;
  viewAllHref: string;
  viewAllLabel: string;
  emptyIcon: LucideIcon;
  emptyTitle: string;
  emptyHint: string;
  children: React.ReactNode[];
}) {
  return (
    <Card size="sm" className="flex h-[21rem] flex-col">
      <CardHeader>
        <CardTitle className="text-base! font-bold">{title}</CardTitle>
        <CardAction>
          <Badge
            variant="secondary"
            className="tabular-nums shadow-[0_2px_8px_-3px_rgb(0_0_0/0.3)]"
          >
            {count}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        {children.length > 0 ? (
          <div className="divide-y divide-border/60">{children}</div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 rounded-card-sm border border-dashed border-border bg-muted/20 px-4 py-5 text-center">
            <span className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <EmptyIcon className="size-4" />
            </span>
            <p className="text-[14px] font-medium">{emptyTitle}</p>
            <p className="max-w-[15rem] text-[12px] text-muted-foreground">
              {emptyHint}
            </p>
          </div>
        )}
      </CardContent>
      {/* The way through to the whole list, at the foot of the block — not a
          button in the corner competing with the count. */}
      <div className="px-(--card-spacing)">
        <Link
          href={viewAllHref}
          className="flex items-center justify-center gap-0.5 border-t border-border pt-2.5 text-xs font-bold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {viewAllLabel}
          <ChevronRight className="size-3.5" />
        </Link>
      </div>
    </Card>
  );
}

/** The subtitle is built from whatever is there, so it never reads " · · ". */
function subtitleOf(item: ApprovalItem): string {
  return [
    item.student,
    item.by ? `by ${item.by}` : null,
    formatRelative(item.created_at),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What the panel is currently showing, if anything. */
type Preview =
  | { kind: "approval"; item: ApprovalItem }
  | { kind: "incident"; item: DashboardIncidentItem };

/** A recorded time, or nothing when the row only ever had a date. */
function timeOf(value: string | null): string | null {
  if (!value || /^00:00(:00)?$/.test(value.trim())) return null;
  const [hours, minutes] = value.split(":");
  const h = Number(hours);
  if (!Number.isFinite(h)) return value;
  const suffix = h < 12 ? "AM" : "PM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${minutes ?? "00"} ${suffix}`;
}

/** One labelled line inside the panel. */
function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border/60 py-2 last:border-b-0">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="text-right text-[13px] font-semibold">{value}</span>
    </div>
  );
}

/**
 * The item itself, in a panel from the right.
 *
 * A queue is worked from the thing, not from its title: a row said "Uploaded
 * from web" and nothing else, and the only way to see what had actually been
 * sent was to leave the dashboard. The photo, the note, the report — whatever
 * the row stands for — opens here, over the list it came from.
 */
function PreviewPanel({
  preview,
  onClose,
  decidesOn,
}: {
  preview: Preview | null;
  onClose: () => void;
  /** A written role's say on deciding this kind here; null for built-in roles. */
  decidesOn: (type: "note" | "media") => boolean | null;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const [isPending, startTransition] = useTransition();
  /*
   * The decision is the office's; the thing itself is everybody's to read.
   *
   * A teacher opens their own pending note or upload from this panel to see
   * where it has got to. Approving it, or turning it down, is the answer the
   * office owes them — so for anybody else the two buttons are not there and
   * only Close remains.
   */
  const canDecideHere =
    preview?.kind === "approval"
      ? decidesOn(preview.item.type === "media" ? "media" : "note")
      : null;
  const canDecide = canDecideHere ?? OFFICE_ROLES.includes(user?.role as Role);
  /* Rejecting asks for a reason — the server refuses without one, and the
     person who wrote the note is the one who has to read it. */
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const isIncident = preview?.kind === "incident";
  const approval = preview?.kind === "approval" ? preview.item : null;
  const incident = isIncident ? preview.item : null;
  const isMedia = approval?.type === "media";
  const mediaUrl = approval?.media_url ?? null;

  const shut = () => {
    setRejecting(false);
    setReason("");
    setError(null);
    onClose();
  };

  /**
   * Approve, or turn down with a reason.
   *
   * Media and notes speak different dialects of the same decision — a post is
   * turned down with status 0 and a `reason`, a note with status 2 and a
   * `reject_reason` — so the panel translates and the caller sees one act.
   */
  const decide = (approve: boolean) => {
    if (!approval) return;
    if (!approve && !reason.trim()) {
      setError("A reason is required to turn this down.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = isMedia
        ? await changePostStatusAction({
            id: approval.id,
            status: approve ? 1 : 0,
            reason: approve ? null : reason.trim(),
          })
        : await changeNoteStatusAction({
            id: approval.id,
            status: approve ? 1 : 2,
            reject_reason: approve ? null : reason.trim(),
          });
      if (!result.ok) {
        setError(result.error ?? "That did not go through.");
        return;
      }
      shut();
      // The counts and the queues on this page are now one item lighter.
      router.refresh();
    });
  };

  return (
    /* Nothing is built until there is something to show: the panel's children
       used to render with no item behind them, and reading the incident's id
       off that nothing threw on every page load. */
    <Dialog open={preview != null} onOpenChange={(open) => !open && shut()}>
      {preview ? (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {incident
                ? incident.nature_of_injury
                : (approval?.title ?? (isMedia ? "Media post" : "Note"))}
            </DialogTitle>
          </DialogHeader>

          {approval ? (
            <>
              {/* The thing itself first. A video is left to the browser's own
                player; an image is loaded behind a skeleton so the panel does
                not open on a blank frame. */}
              {isMedia && mediaUrl ? (
                isVideoFile(mediaUrl) ? (
                  /* No width of its own: the panel's body is a column that
                   stretches its children, and `w-full` meant the full body
                   *plus* the side margins, so the video hung over the edge.
                   Capped in height too, or a portrait video pushes the details
                   and the buttons out of sight. */
                  <video
                    src={mediaUrl}
                    controls
                    className="max-h-[55vh] rounded-card bg-black object-contain"
                  />
                ) : (
                  <LoadingImage
                    src={mediaUrl}
                    alt={approval.title ?? "Media post"}
                    fit="natural"
                    className="max-h-[55vh] overflow-hidden rounded-card"
                    imageClassName="object-contain"
                  />
                )
              ) : null}

              {/* Notes and posts are often saved with the title as their body,
                and printing it under the heading reads as a mistake. */}
              {approval.description &&
              approval.description.trim() !== approval.title?.trim() ? (
                <p className="text-[13px] leading-relaxed whitespace-pre-wrap">
                  {approval.description}
                </p>
              ) : null}

              <div>
                {approval.student ? (
                  <Detail label="Student" value={approval.student} />
                ) : null}
                {approval.by ? (
                  <Detail label="Sent by" value={approval.by} />
                ) : null}
                <Detail
                  label="When"
                  value={formatDateTime(approval.created_at)}
                />
                <Detail label="Status" value="Pending approval" />
              </div>

              {approval.attachment_url ? (
                <a
                  href={approval.attachment_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[13px] font-semibold text-primary hover:underline"
                >
                  Open the attachment
                </a>
              ) : null}
            </>
          ) : null}

          {incident ? (
            <div>
              <Detail
                label="Student"
                value={incident.student_names.join(", ") || "—"}
              />
              <Detail label="Date" value={formatDate(incident.incident_date)} />
              {/* Midnight here means "no time was recorded", not midnight. */}
              {timeOf(incident.incident_time) ? (
                <Detail label="Time" value={timeOf(incident.incident_time)!} />
              ) : null}
              <Detail label="Status" value={incident.status_label} />
            </div>
          ) : null}

          {/* Turning something down needs a reason, and it is asked for here
            rather than in a second dialog on top of this one. */}
          {approval && rejecting ? (
            <Textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Why is this being turned down?"
              rows={3}
              autoFocus
            />
          ) : null}
          {error ? (
            <p className="text-[13px] font-medium text-danger">{error}</p>
          ) : null}

          <DialogFooter>
            {approval ? (
              <>
                <Button variant="outline" onClick={shut} disabled={isPending}>
                  Close
                </Button>
                {/*
                  A note can be corrected while it waits — a typo is easier
                  to fix than to reject and have written again. The office
                  edits anyone's, a teacher their own; the edit page and the
                  server hold that line, this only opens the door to it.
                */}
                {approval.type === "note" ? (
                  <Button
                    variant="outline"
                    render={
                      <Link href={ROUTES.schoolAdmin.noteEdit(approval.id)} />
                    }
                    onClick={shut}
                    disabled={isPending}
                  >
                    Edit
                  </Button>
                ) : null}
                {canDecide ? (
                  <>
                    <Button
                      variant="soft-danger"
                      onClick={() =>
                        rejecting ? decide(false) : setRejecting(true)
                      }
                      disabled={isPending}
                    >
                      Reject
                    </Button>
                    <Button onClick={() => decide(true)} disabled={isPending}>
                      Approve
                    </Button>
                  </>
                ) : null}
              </>
            ) : (
              <>
                <Button variant="outline" onClick={shut}>
                  Close
                </Button>
                <Button
                  render={
                    <Link
                      href={ROUTES.schoolAdmin.incidentDetail(
                        incident?.id ?? 0,
                      )}
                    />
                  }
                >
                  Open the report
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

export function PendingPanels({
  approvals,
  incidents,
  pendingNotes,
  pendingMedia,
  isTeacher = false,
}: {
  approvals: ApprovalItem[];
  incidents: DashboardIncidentItem[];
  pendingNotes: number;
  pendingMedia: number;
  isTeacher?: boolean;
}) {
  const notes = approvals.filter((item) => item.type === "note");
  const media = approvals.filter((item) => item.type === "media");
  const [preview, setPreview] = useState<Preview | null>(null);

  /*
   * A written role sees only the queues its modules reach — the same rule the
   * server applies to what it sends. Built-in roles keep every panel.
   */
  const queueLevel = isTeacher ? "write" : "admin";
  const approvesAll = useCan("daily_activity", queueLevel);
  const approvesNotes = useCan("notes", queueLevel);
  const approvesMedia = useCan("media", queueLevel);
  /* The queues are Daily activity's: No access there hides them here too. */
  const seesQueues = useCan("daily_activity", "read");
  const showNotes =
    approvesAll === null || (!!seesQueues && (approvesAll || !!approvesNotes));
  const showMedia =
    approvesAll === null || (!!seesQueues && (approvesAll || !!approvesMedia));
  const showIncidents = useCan("incidents", "read") ?? true;
  /*
   * Deciding from here is Admin on the queue's own module for a written role -
   * Daily activity, or Notes / Media - the same level the server asks for.
   * Anything less shows the queue without the two buttons.
   */
  const decidesAll = useCan("daily_activity", "admin");
  const decidesNotes = useCan("notes", "admin");
  const decidesMedia = useCan("media", "admin");
  const decidesOn = (type: "note" | "media"): boolean | null =>
    decidesAll === null
      ? null
      : Boolean(decidesAll || (type === "media" ? decidesMedia : decidesNotes));

  if (!showNotes && !showMedia && !showIncidents) return null;

  return (
    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
      {showNotes ? (
        <PendingBlock
          title="Notes"
          count={pendingNotes}
          viewAllHref={ROUTES.schoolAdmin.dailyActivityNotes}
          viewAllLabel="View all notes"
          emptyIcon={Inbox}
          emptyTitle="Nothing to review"
          emptyHint="Notes awaiting approval will land here."
        >
          {notes.slice(0, VISIBLE_ROWS).map((item) => (
            <Row
              key={`note-${item.id}`}
              icon={FileText}
              tone="bg-warning-soft text-warning"
              title={item.title || "Note"}
              subtitle={subtitleOf(item)}
              badge="Pending"
              badgeTone="warning"
              onOpen={() => setPreview({ kind: "approval", item })}
            />
          ))}
        </PendingBlock>
      ) : null}

      {showMedia ? (
        <PendingBlock
          title="Media"
          count={pendingMedia}
          viewAllHref={ROUTES.schoolAdmin.dailyActivityMedia}
          viewAllLabel="View all media"
          emptyIcon={Inbox}
          emptyTitle="Nothing to review"
          emptyHint="Media awaiting approval will land here."
        >
          {media.slice(0, VISIBLE_ROWS).map((item) => (
            <Row
              key={`media-${item.id}`}
              icon={ImageIcon}
              tone="bg-info-soft text-info"
              title={item.title || "Media post"}
              subtitle={subtitleOf(item)}
              badge="Pending"
              badgeTone="warning"
              onOpen={() => setPreview({ kind: "approval", item })}
            />
          ))}
        </PendingBlock>
      ) : null}

      {showIncidents ? (
        <PendingBlock
          title="Incidents"
          count={incidents.length}
          viewAllHref={`${ROUTES.schoolAdmin.incidents}?status=${INCIDENT_STATUS.PENDING}`}
          viewAllLabel="View all incidents"
          emptyIcon={AlertTriangle}
          emptyTitle="No incidents reported"
          emptyHint="Reported student incidents will show up here."
        >
          {incidents.slice(0, VISIBLE_ROWS).map((incident) => (
            <Row
              key={`incident-${incident.id}`}
              icon={AlertTriangle}
              tone="bg-danger-soft text-danger"
              title={incident.nature_of_injury}
              subtitle={[
                incident.student_names.join(", "),
                formatDate(incident.incident_date),
              ]
                .filter(Boolean)
                .join(" · ")}
              badge={incident.status_label}
              badgeTone={incidentTone(incident.status)}
              onOpen={() => setPreview({ kind: "incident", item: incident })}
            />
          ))}
        </PendingBlock>
      ) : null}

      <PreviewPanel
        preview={preview}
        onClose={() => setPreview(null)}
        decidesOn={decidesOn}
      />
    </div>
  );
}
