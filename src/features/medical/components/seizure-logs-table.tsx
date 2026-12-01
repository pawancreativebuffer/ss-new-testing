"use client";

/**
 * Per-student seizure logs — mirrors the legacy `TrackSeizureController@studentLogs`
 * (CLAUDE.md §4, Phase 5c). Lists all seizures for one kid, id DESC. Each row shows the
 * captured fields and the logging staff member's name. Edit/Delete per row; "Add Seizure"
 * pre-selects this student.
 *
 * Columns: Date · Start · End · Type · Antecedent · Postictal · Medication Given · Staff ·
 * Action [Edit/Delete].
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { formatDate } from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
/*
 * A question with two buttons is not a panel of work — deletes stay centred,
 * where the eye already is when the button is pressed.
 */
import {
  Dialog as ConfirmDialog,
  DialogClose as ConfirmDialogClose,
  DialogContent as ConfirmDialogContent,
  DialogDescription as ConfirmDialogDescription,
  DialogFooter as ConfirmDialogFooter,
  DialogHeader as ConfirmDialogHeader,
  DialogTitle as ConfirmDialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, useOnce } from "@/shared/ui";

import { deleteSeizureAction } from "../actions";
import type { SeizureItem } from "../types";
import { SeizureForm } from "./seizure-form";

/** The seven colours the app gives the types — a record reads the same on both. */
const SEIZURE_TYPE_COLORS: Record<string, string> = {
  "simple partial seizure": "#FF6B6B",
  "complex partial seizure": "#4ECDC4",
  absence: "#45B7D1",
  atonic: "#D5D5D5",
  myoclonic: "#FFB84D",
  clonic: "#8B5CF6",
  tonic: "#FF9F00",
};

function seizureTypeColor(type: string | null | undefined): string {
  return SEIZURE_TYPE_COLORS[(type ?? "").toLowerCase()] ?? "#8E8E93";
}

/** How long it lasted, from its two times. */
/** One line of the log — left out when it says nothing. */
function Detail({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  if (!value?.trim()) return null;
  return (
    <p className="mt-1.5 text-xs">
      <span className="font-bold text-muted-foreground">{label}: </span>
      {value}
    </p>
  );
}

/** "HH:mm" or "HH:mm:ss" → seconds since midnight, or null if it is neither. */
function secondsOfDay(value: string): number | null {
  const parts = value.split(":").map(Number);
  const [h, m, sec = 0] = parts;
  if (parts.length < 2 || ![h, m, sec].every(Number.isFinite)) return null;
  return (h ?? 0) * 3600 + (m ?? 0) * 60 + sec;
}

/**
 * How long it lasted, to the second.
 *
 * Seconds are the point of this record — most seizures are over inside a
 * minute, and the duration is what a doctor asks for first. It used to read
 * only hours and minutes, so a forty-second seizure was written down as "0m".
 * Older rows carry no seconds and still read the same as they always did.
 */
function seizureDuration(
  start: string | null | undefined,
  end: string | null | undefined,
): string | null {
  if (!start || !end) return null;
  const from = secondsOfDay(start);
  const to = secondsOfDay(end);
  if (from === null || to === null) return null;
  const total = to - from;
  if (total < 0) return null;

  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0)
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  return `${seconds}s`;
}

export function SeizureLogsTable({
  kidId,
  kidName,
  seizures,
}: {
  kidId: number;
  kidName: string | null;
  seizures: SeizureItem[];
}) {
  const router = useRouter();
  /* Deleting a log is Admin on Seizures for a written role. */
  const canDelete = useCan("seizures", "admin") ?? true;
  /* Adding and editing a log is Write on Seizures; Read only looks. */
  const canWrite = useCan("seizures", "write") ?? true;
  const [toDelete, setToDelete] = useState<SeizureItem | null>(null);
  const [editing, setEditing] = useState<SeizureItem | null>(null);
  const [creating, setCreating] = useState(false);

  const [onConfirmDelete, isDeleting] = useOnce(async () => {
    if (!toDelete) return;
    const result = await deleteSeizureAction(toDelete.id, kidId);
    if (result.ok) {
      toast.success("Seizure log deleted.");
      router.refresh();
    } else {
      toast.error(result.error);
    }
    setToDelete(null);
  });

  /*
   * Writing a log happens in this panel, not in one on top of it.
   *
   * A sheet opened inside a sheet cannot be dismissed — the panel underneath
   * holds the focus — so the form takes the list's place and Cancel brings the
   * list back.
   */
  if (creating || editing) {
    const isEdit = editing !== null;
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <p className="flex-1 text-[14px] font-bold">
            {isEdit ? "Edit seizure log" : "Add seizure log"}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="rounded-chip"
            onClick={() => {
              setCreating(false);
              setEditing(null);
            }}
          >
            Back to logs
          </Button>
        </div>

        <SeizureForm
          mode={isEdit ? "edit" : "create"}
          seizureId={editing?.id}
          initial={editing}
          presetKidId={kidId}
          students={[{ value: String(kidId), label: kidName ?? "Student" }]}
          embedded
          onCancel={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSuccess={() => {
            setCreating(false);
            setEditing(null);
            router.refresh();
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* The heading a writable list carries, as on the phone: how many, and
          Add beside it. */}
      <div className="flex items-center gap-2">
        <p className="flex-1 text-[14px] font-bold">
          Seizures ({seizures.length})
        </p>
        {/* Every log the child has, as one printed report — what a
            parent is asked for at a doctor's appointment. */}
        {seizures.length > 0 ? (
          <Button
            variant="soft-danger"
            size="sm"
            className="rounded-chip"
            render={
              <a
                href={`/api/track-seizure/download/${kidId}`}
                target="_blank"
                rel="noopener noreferrer"
              />
            }
          >
            <FileText className="mr-1 size-4" /> Seizure report
          </Button>
        ) : null}
        {canWrite ? (
          <Button
            variant="soft-danger"
            size="sm"
            className="rounded-chip"
            onClick={() => setCreating(true)}
          >
            <Plus className="mr-1 size-4" /> Add seizure log
          </Button>
        ) : null}
      </div>

      {/* A card per log — a nine-column table does not fit in a panel. */}
      {seizures.length === 0 ? (
        <EmptyState
          title="No seizures logged"
          description={`Nothing has been recorded for ${kidName ?? "this student"}.`}
        />
      ) : (
        <div className="space-y-2.5">
          {seizures.map((s) => {
            const duration = seizureDuration(s.start_time, s.end_time);
            return (
              <div
                key={s.id}
                className="rounded-chip border border-border bg-card px-3.5 py-3"
              >
                <div className="flex items-center gap-2.5">
                  {/* The seven colours the app gives the types. */}
                  <span
                    aria-hidden
                    className="size-2.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: seizureTypeColor(s.type_of_seizures),
                    }}
                  />
                  <p className="flex-1 truncate text-[14px] font-bold">
                    {s.type_of_seizures ?? "Seizure"}
                  </p>
                  {canWrite ? (
                    <Button
                      variant="soft-success"
                      size="icon"
                      className="size-8 rounded-chip"
                      title="Edit log"
                      onClick={() => setEditing(s)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  ) : null}
                  {canDelete ? (
                    <Button
                      variant="soft-danger"
                      size="icon"
                      className="size-8 rounded-chip"
                      title="Delete log"
                      onClick={() => setToDelete(s)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  ) : null}
                </div>

                <p className="mt-2 text-xs text-muted-foreground">
                  {s.date ? formatDate(s.date, "MMM d, yyyy") : "—"} ·{" "}
                  {formatTimeLabel(s.start_time) ?? "—"} –{" "}
                  {formatTimeLabel(s.end_time) ?? "—"}
                  {duration ? ` · ${duration}` : ""}
                </p>

                <Detail label="Antecedent" value={s.antecedent} />
                <Detail label="Postictal" value={s.postical} />
                <Detail label="Medication given" value={s.medication_given} />

                {s.user_name ? (
                  <p className="mt-2 text-[12px] text-muted-foreground">
                    Recorded by {s.user_name}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>Delete seizure log?</ConfirmDialogTitle>
            <ConfirmDialogDescription>
              The log from <strong>{toDelete?.date ?? "this day"}</strong> comes
              off the child&apos;s record. The school keeps a copy, but nobody
              will see it here again.
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogClose render={<Button variant="outline" />}>
              Cancel
            </ConfirmDialogClose>
            <Button
              variant="destructive"
              onClick={onConfirmDelete}
              disabled={isDeleting}
            >
              {isDeleting ? "Deleting…" : "Delete"}
            </Button>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </div>
  );
}
