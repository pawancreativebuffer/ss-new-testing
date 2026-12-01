"use client";

/**
 * One incident report, in full — the app's own detail sheet on the web.
 *
 * The order is the app's: when it happened, who was involved and who was
 * there; then what was done, who was told and anything else worth recording;
 * the photograph; the report itself as a PDF; and the three signature lines.
 *
 * Who reads it decides what is offered. An admin approves or rejects, and
 * signing is separate from approving — the office usually signs when the report
 * is written and lets it through once staff and the family have signed too.
 * The person whose line is still blank gets a tile they can sign; the other two
 * are only ever read. The portal has no parent login, so the family's line here
 * is a record rather than a task.
 */
import { useState, useTransition, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { formatDate } from "@/lib/format";
import { uploadFailure, uploadToS3 } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import {
  ConfirmDialog,
  FieldError,
  StatusBadge,
  useOnce,
  type StatusTone,
} from "@/shared/ui";
import { LoadingImage } from "@/shared/ui/loading-image";

import {
  adminSignIncidentAction,
  deleteIncidentAction,
  teacherSignIncidentAction,
} from "../actions";
import { INCIDENT_STATUS, type IncidentDetail } from "../types";
import { SignaturePad } from "./signature-pad";

// Lazy-loaded modal: shipped in its own client chunk, fetched on demand instead of in the parent's bundle.
const ApproveDialog = dynamic(() =>
  import("./approve-dialog").then((m) => m.ApproveDialog),
);
// Lazy-loaded modal: shipped in its own client chunk, fetched on demand instead of in the parent's bundle.
const DeclineDialog = dynamic(() =>
  import("./decline-dialog").then((m) => m.DeclineDialog),
);

/** A group of facts, held together by a hairline instead of a fill. */
function Block({ children }: { children: ReactNode }) {
  return (
    <dl className="rounded-control border border-border px-4">{children}</dl>
  );
}

/** The label on the left, what it says on the right. */
function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-border py-3 first:border-t-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-right text-[14px] font-semibold">
        {value || <span className="text-border">—</span>}
      </dd>
    </div>
  );
}

function formatTime(time: string | null): string {
  if (!time) return "";
  const [hStr, mStr] = time.split(":");
  let h = Number(hStr);
  const m = mStr ?? "00";
  if (Number.isNaN(h)) return time;
  const period = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${period}`;
}

/**
 * One signature, or the space where it is not.
 *
 * Naming the person under the line says whose it is without a word of
 * explaining — the one taken while the report is written is the staff line,
 * whoever wrote it, and the office's line is the approval.
 */
function Signature({
  label,
  who,
  url,
  onSign,
}: {
  label: string;
  who?: string | null;
  url: string | null;
  /** Present only on the line this person is entitled to sign. */
  onSign?: () => void;
}) {
  const box = (
    <div
      className={cn(
        "mt-auto flex h-16 w-full items-center justify-center rounded-chip border bg-card",
        onSign
          ? "border-success-foreground/40 bg-success-soft"
          : "border-border",
      )}
    >
      {url ? (
        <LoadingImage
          src={url}
          alt={label}
          className="size-full bg-transparent"
          imageClassName="object-contain"
        />
      ) : (
        <span
          className={cn(
            "text-[12px] font-bold",
            onSign ? "text-success-foreground" : "text-muted-foreground",
          )}
        >
          {onSign ? "Click to sign" : "Not signed"}
        </span>
      )}
    </div>
  );

  return (
    /* The three boxes start on one line: only the staff line carries a name,
       and a blank one still holds its row rather than collapsing. */
    <div className="flex flex-col">
      <p className="text-[12px] font-bold text-muted-foreground">{label}</p>
      <p className="mb-1.5 truncate text-[12px] text-muted-foreground">
        {who?.trim() || "\u00A0"}
      </p>
      {onSign ? (
        <button
          type="button"
          onClick={onSign}
          aria-label={`Sign as ${label}`}
          className="mt-auto w-full"
        >
          {box}
        </button>
      ) : (
        box
      )}
    </div>
  );
}

export function IncidentDetailView({ incident }: { incident: IncidentDetail }) {
  const { user } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  /* Deciding and signing as the office: School Admin, or a written role with
     Admin on Incidents. Deleting is Write for a written role. */
  const isAdmin =
    useCan("incidents", "admin") ?? user?.role === ROLE.SCHOOL_ADMIN;
  const canWrite = useCan("incidents", "write") ?? true;
  /* Deleting a report is Admin on Incidents for a written role. */
  const canDelete = useCan("incidents", "admin") ?? true;

  const [approveOpen, setApproveOpen] = useState(false);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [signing, setSigning] = useState<"staff" | "admin" | null>(null);
  const [signFile, setSignFile] = useState<File | null>(null);
  const [signError, setSignError] = useState("");
  const [isDeleting, startDelete] = useTransition();

  const isPending = incident.status === INCIDENT_STATUS.PENDING;

  /* Each role signs its own line and nobody else's, and a line already signed
     is not offered again — replacing a signature is not something these
     endpoints do. */
  const mySlot: "staff" | "admin" | null = isAdmin
    ? incident.admin_sign_url
      ? null
      : "admin"
    : incident.teacher_sign_url || !canWrite
      ? null
      : "staff";

  const statusTone: StatusTone =
    incident.status === INCIDENT_STATUS.APPROVED
      ? "success"
      : incident.status === INCIDENT_STATUS.REJECTED
        ? "danger"
        : "warning";

  const when = [
    incident.incident_date ? formatDate(incident.incident_date) : null,
    formatTime(incident.incident_time) || null,
  ]
    .filter(Boolean)
    .join(" · ");

  const [onSaveSignature, isSaving] = useOnce(async () => {
    if (!signFile) {
      setSignError("Sign before saving.");
      return;
    }
    setSignError("");
    const slot = signing;
    const fd = new FormData();
    fd.append("incident_id", String(incident.id));
    /* A signature that never reached the bucket used to be caught by nobody,
       leaving the button spinning over a signature nothing had recorded. */
    let key: string;
    try {
      key = await uploadToS3(signFile, {
        category: "incidents",
        scope: incident.id,
      });
    } catch (uploadError) {
      const why = uploadFailure(uploadError);
      setSignError(why);
      toast.error(why);
      return;
    }
    fd.append(
      slot === "admin" ? "admin_sign_file_key" : "teacher_sign_file_key",
      key,
    );
    const res =
      slot === "admin"
        ? await adminSignIncidentAction(fd)
        : await teacherSignIncidentAction(fd);
    if (res.ok) {
      toast.success("Signature saved.");
      setSignFile(null);
      setSigning(null);
      router.refresh();
    } else {
      toast.error(res.error);
    }
  });

  /*
   * A decision changes what this panel says, not where the reader is.
   *
   * Approving a report or sending it back is an answer about the report being
   * read — the office decides and goes on reading it — so the panel stays and
   * is simply asked again, with the list behind it. The dialogs call this only
   * from inside their own success branch.
   */
  const onDecided = () => {
    router.refresh();
    /* Fire and forget: awaiting every query in the cache holds the panel open
       until the slowest of them answers. */
    void queryClient.invalidateQueries();
  };

  const onDelete = () => {
    startDelete(async () => {
      const res = await deleteIncidentAction(incident.id);
      if (res.ok) {
        toast.success("Incident deleted.");
        setDeleteOpen(false);
        router.push(ROUTES.schoolAdmin.incidents);
      } else {
        toast.error(res.error);
      }
    });
  };

  return (
    <div className="space-y-4">
      {/* What the report is: its state, and whether the family ever sees it. */}
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={statusTone}>{incident.status_label}</StatusBadge>
        {incident.staff_only ? (
          <span className="rounded-chip border border-border px-2.5 py-1 text-[12px] font-bold text-muted-foreground">
            Staff only
          </span>
        ) : null}
      </div>

      <Block>
        <Row label="When" value={when} />
        <Row
          label="Students"
          value={
            incident.students.map((s) => s.name ?? "Student").join(", ") || null
          }
        />
        <Row label="Staff present" value={incident.teacher_name} />
      </Block>

      <Block>
        <Row
          label="First aid administered"
          value={incident.first_aid_administered}
        />
        <Row label="Parent notified" value={incident.parent_notified} />
        <Row label="Note" value={incident.note} />
      </Block>

      {incident.status === INCIDENT_STATUS.REJECTED ? (
        <div className="rounded-control bg-danger-soft px-4 py-3.5">
          <p className="mb-1 text-[12px] font-bold tracking-wide text-danger-foreground uppercase">
            Rejected because
          </p>
          <p className="text-[14px] text-danger-foreground">
            {incident.rejection_reason ?? "No reason was given."}
          </p>
        </div>
      ) : null}

      {incident.incident_pic_url ? (
        <LoadingImage
          src={incident.incident_pic_url}
          alt="Incident"
          className="h-48 w-full rounded-control border border-border"
        />
      ) : null}

      <Button
        variant="soft-danger"
        className="w-full"
        render={
          <a
            href={`/api/incidents/download/${incident.id}`}
            target="_blank"
            rel="noreferrer"
          />
        }
      >
        <FileText className="size-4" />
        Open full report
      </Button>

      <section className="space-y-2.5">
        <p className="text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
          Signatures
        </p>
        <div className="grid grid-cols-3 gap-2.5">
          <Signature
            label="Staff"
            who={incident.teacher_name}
            url={incident.teacher_sign_url}
            onSign={mySlot === "staff" ? () => setSigning("staff") : undefined}
          />
          <Signature
            label="Admin"
            url={incident.admin_sign_url}
            onSign={mySlot === "admin" ? () => setSigning("admin") : undefined}
          />
          <Signature label="Parent" url={incident.parent_sign_url} />
        </div>

        {/* The pad opens under the tiles rather than in a second panel over
            this one — a signature is a stroke, not a form. */}
        {signing ? (
          <div className="space-y-2 pt-1">
            <SignaturePad
              label=""
              fileName={signing === "admin" ? "admin-sign" : "teacher-sign"}
              onChange={setSignFile}
            />
            <FieldError>{signError}</FieldError>
            <div className="flex items-center justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setSigning(null);
                  setSignFile(null);
                  setSignError("");
                }}
                disabled={isSaving}
              >
                Cancel
              </Button>
              <Button onClick={onSaveSignature} disabled={isSaving}>
                {isSaving ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : null}
                Save signature
              </Button>
            </div>
          </div>
        ) : null}
      </section>

      {isAdmin && isPending ? (
        <div className="flex gap-2">
          <Button
            variant="soft-danger"
            className="flex-1"
            onClick={() => setDeclineOpen(true)}
          >
            Reject
          </Button>
          <Button
            variant="soft-success"
            className="flex-1"
            onClick={() => setApproveOpen(true)}
          >
            Approve
          </Button>
        </div>
      ) : null}

      {canDelete ? (
        <Button
          variant="destructive"
          className="w-full"
          onClick={() => setDeleteOpen(true)}
        >
          Delete report
        </Button>
      ) : null}

      <ApproveDialog
        incidentId={incident.id}
        open={approveOpen}
        onOpenChange={setApproveOpen}
        onApproved={onDecided}
      />
      <DeclineDialog
        incidentId={incident.id}
        open={declineOpen}
        onOpenChange={setDeclineOpen}
        onDeclined={onDecided}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete this incident report?"
        description="The report comes off the list along with the children named on it and the signatures it carries. It cannot be brought back from here."
        confirmLabel={isDeleting ? "Deleting…" : "Delete report"}
        loading={isDeleting}
        destructive
        onConfirm={onDelete}
      />
    </div>
  );
}
