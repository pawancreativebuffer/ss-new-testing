"use client";

/**
 * Note create/edit form. Fields mirror the legacy add/edit note modal (CLAUDE.md §6):
 * Student (required), Description, Date, Time, and an optional attachment. The title is
 * derived server-side from the first sentence of the description.
 */
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Loader2, Paperclip, X } from "lucide-react";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { nowTimeInputValue, toTimeInputValue } from "@/lib/time";
import { uploadFailure, uploadToS3 } from "@/lib/upload";
import { todayISO } from "@/lib/validations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormSelect } from "@/shared/ui";
import { useCloseAfterSave } from "@/shared/ui/route-drawer";

import {
  createNoteAction,
  studentOptionsAction,
  updateNoteAction,
} from "../actions";
import type { NoteDetail } from "../types";

export function NoteForm({
  mode,
  noteId,
  initial = null,
  embedded = false,
  onSuccess,
  onCancel,
}: {
  mode: "create" | "edit";
  noteId?: number;
  initial?: NoteDetail | null;
  /** When rendered inside a dialog: suppress page navigation and use the callbacks below. */
  embedded?: boolean;
  onSuccess?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const closeAfterSave = useCloseAfterSave();
  const queryClient = useQueryClient();
  const [isPending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");

  const [studentId, setStudentId] = useState(
    initial?.student_user_id != null ? String(initial.student_user_id) : "",
  );
  const [description, setDescription] = useState(initial?.description ?? "");
  const [noteDate, setNoteDate] = useState(initial?.note_date ?? "");
  /*
   * The time the note already carries.
   *
   * Every other field is seeded from the record; this one started empty on
   * every edit, so a note opened to fix a typo lost its time the moment it was
   * saved — the form sent back the blank. And a time input understands only
   * `HH:MM`, while the record carries what people read ("11:22 AM"), so the
   * value has to be translated on the way in. `toTimeInputValue` was written
   * for the payroll form, which had this same bug.
   */
  const [noteTime, setNoteTime] = useState(
    toTimeInputValue(initial?.note_time),
  );
  /*
   * A note is stamped today, now — when it is written and again when it is
   * changed, so its date and time say when it was last touched. The teacher
   * only changes them when that is not right.
   *
   * Filled in once the page is in the browser rather than as the first state:
   * the page is first built on the server, whose clock is UTC, and a note
   * started at eight in the evening in Florida would open on tomorrow's date.
   * A one-time sync from the device clock, in an effect so the first client
   * render matches the server's (the same reason as `use-paginated-list`).
   */
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    setNoteDate(todayISO());
    setNoteTime(nowTimeInputValue());
  }, [initial]);
  /* eslint-enable react-hooks/set-state-in-effect */
  // Per-field errors keyed by form field name (student · description · date · time).
  const [errors, setErrors] = useState<Record<string, string>>({});

  const { data: students = [] } = useQuery({
    queryKey: ["notes", "student-options"],
    queryFn: () => studentOptionsAction(),
  });

  const isEdit = mode === "edit";

  // Map server field-error keys (schema names) onto this form's field names.
  const SERVER_TO_FIELD: Record<string, string> = {
    note_attendee_user_id: "student",
    description: "description",
    note_date: "date",
    note_time: "time",
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!studentId) nextErrors.student = "Choose a student.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const payload: Record<string, unknown> = {
      note_attendee_user_id: Number(studentId),
      description: description || null,
      note_date: noteDate || null,
      note_time: noteTime || null,
    };
    if (isEdit) payload.id = noteId;

    const formData = new FormData();
    formData.set("payload", JSON.stringify(payload));
    const file = fileRef.current?.files?.[0];

    start(async () => {
      /* The attachment goes straight to S3; the note only names its key. A
         refused file used to be caught by nobody, leaving the form spinning
         over an attachment that never arrived. */
      if (file) {
        try {
          formData.set(
            "file_key",
            await uploadToS3(file, { category: "notes" }),
          );
        } catch (uploadError) {
          toast.error(uploadFailure(uploadError));
          return;
        }
      }
      const res = isEdit
        ? await updateNoteAction(formData)
        : await createNoteAction(formData);
      if (res.ok) {
        toast.success(isEdit ? "Note updated." : "Note added.");
        /* Fire and forget: awaiting every query in the cache holds the
           panel open until the slowest of them answers. */
        void queryClient.invalidateQueries();
        if (embedded) {
          onSuccess?.();
        } else {
          closeAfterSave(ROUTES.schoolAdmin.notes);
        }
      } else {
        // Attach any server field errors to their fields; else surface as a toast.
        const mapped: Record<string, string> = {};
        for (const [key, message] of Object.entries(res.fieldErrors ?? {})) {
          mapped[SERVER_TO_FIELD[key] ?? key] = message;
        }
        setErrors(mapped);
        toast.error(res.error);
      }
    });
  };

  return (
    <form
      onSubmit={onSubmit}
      /* Nothing in the form is squeezed; the panel scrolls. */
      className="flex flex-1 flex-col gap-5 [&>*]:shrink-0"
    >
      <div className="space-y-1.5">
        <Label>
          About <span className="text-destructive">*</span>
        </Label>
        <FormSelect
          value={studentId || "__none__"}
          onChange={(v) => {
            setStudentId(v === "__none__" ? "" : v);
            setErrors((p) => ({ ...p, student: "" }));
          }}
          options={[
            { value: "__none__", label: "Choose a student" },
            ...students,
          ]}
          placeholder="Choose a student"
        />
        {errors.student ? (
          <p className="text-xs text-destructive">{errors.student}</p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="description">
          Note <span className="text-destructive">*</span>
        </Label>
        <Textarea
          id="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={4}
          placeholder="What the family should know"
        />
        {errors.description ? (
          <p className="text-xs text-destructive">{errors.description}</p>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="note_date">
            Date <span className="text-destructive">*</span>
          </Label>
          <Input
            id="note_date"
            type="date"
            value={noteDate}
            onChange={(e) => setNoteDate(e.target.value)}
          />
          {errors.date ? (
            <p className="text-xs text-destructive">{errors.date}</p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="note_time">
            Time <span className="text-destructive">*</span>
          </Label>
          <Input
            id="note_time"
            type="time"
            value={noteTime}
            onChange={(e) => setNoteTime(e.target.value)}
          />
          {errors.time ? (
            <p className="text-xs text-destructive">{errors.time}</p>
          ) : null}
        </div>
      </div>

      {/* One button that says what it does, and the file's own name once it is
          chosen — a bare file input said "No file chosen" and nothing else. */}
      <div className="space-y-1.5">
        <Label>Attachment</Label>
        <input
          ref={fileRef}
          id="file"
          type="file"
          className="hidden"
          onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")}
        />
        {fileName ? (
          <div className="flex h-10 items-center gap-2.5 rounded-control border border-border px-3.5">
            <Paperclip className="size-4 shrink-0 text-muted-foreground" />
            <span className="flex-1 truncate text-sm">{fileName}</span>
            <button
              type="button"
              aria-label="Remove attachment"
              className="text-muted-foreground transition-colors hover:text-destructive"
              onClick={() => {
                if (fileRef.current) fileRef.current.value = "";
                setFileName("");
              }}
            >
              <X className="size-4" />
            </button>
          </div>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="w-full gap-2"
            onClick={() => fileRef.current?.click()}
          >
            <FileUp className="size-4" />
            Attach a file
          </Button>
        )}
        <p className="text-[12px] text-muted-foreground">
          {isEdit && initial?.file_url
            ? "A file is already attached. Choosing one replaces it."
            : "Optional."}
        </p>
      </div>

      <div className="mt-auto flex items-center justify-end gap-2 border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => (embedded ? onCancel?.() : router.back())}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          {isEdit ? "Save changes" : "Send note"}
        </Button>
      </div>
    </form>
  );
}
