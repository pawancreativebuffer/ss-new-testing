"use client";

/**
 * Upload a Form & Request (type 1) or Document (type 0). Mirrors the legacy
 * `addFormRequestOrDocuments` modal: audience ("Send to" / "Assign to") + a drag-and-drop
 * attachment zone (PDF, max 3 Mb). Posts `FormData`.
 */
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Paperclip, Upload, X } from "lucide-react";
import { toast } from "sonner";

import { ROLE } from "@/config/constants";
import { uploadFailure, uploadToS3 } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FormSelect, useOnce } from "@/shared/ui";
import { handleCloseRequest } from "@/shared/ui/dismiss-guard";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  createDocumentAction,
  documentRecipientOptionsAction,
} from "../actions";
import { DOCUMENT_AUDIENCE } from "../types";

const MAX_FILE_BYTES = 3 * 1024 * 1024; // 3 Mb

export function DocumentFormDialog({
  type,
  open,
  onOpenChange,
}: {
  type: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [audience, setAudience] = useState("");
  const [kidIds, setKidIds] = useState<number[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const { user } = useAuth();
  /* A teacher may send to their own students and to nobody else, so there is
     nothing to choose between — the one audience is chosen for them. */
  const isTeacher = user?.role === ROLE.TEACHER;
  const choices = isTeacher
    ? DOCUMENT_AUDIENCE.filter((o) => o.value === String(ROLE.KID))
    : DOCUMENT_AUDIENCE;

  const isForm = type === 1;
  /* Chosen for them rather than set from an effect, so the first render is
     already right and nothing is written during one. */
  const audienceValue = isTeacher ? String(ROLE.KID) : audience;
  const isForStudents = audienceValue === String(ROLE.KID);

  /* Only the children it is for, and only while the question applies. */
  const recipients = useQuery({
    queryKey: ["documents", "recipients"],
    queryFn: () => documentRecipientOptionsAction(),
    enabled: open && isForStudents,
    staleTime: 5 * 60_000,
  });
  const kidOptions = recipients.data?.kids ?? [];

  const pickFile = (f: File | null) => {
    if (f && f.size > MAX_FILE_BYTES) {
      setError("That file is over 3 MB. Please choose a smaller one.");
      return;
    }
    setError(null);
    setFile(f);
  };

  const [submit, isPending] = useOnce(async () => {
    if (!audienceValue) {
      setError("Select who this is for.");
      return;
    }
    if (!file) {
      setError("Choose a file to upload.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("That file is over 3 MB. Please choose a smaller one.");
      return;
    }
    setError(null);

    const payload: Record<string, unknown> = {
      type,
      teacher_ids: [],
      kid_ids: isForStudents ? kidIds : [],
    };
    if (isForm) payload.send_to = Number(audienceValue);
    else payload.assign_to = Number(audienceValue);

    const formData = new FormData();
    formData.set("payload", JSON.stringify(payload));

    /*
     * The file goes straight to S3; the document only names its key.
     *
     * A refused file used to throw out of here and be caught by nobody: the
     * panel sat with its button spinning and no word of what had gone wrong,
     * whether the file was too large or the upload itself had failed.
     */
    try {
      formData.set(
        "attachment_key",
        await uploadToS3(file, { category: "documents" }),
      );
    } catch (uploadError) {
      const why = uploadFailure(uploadError);
      setError(why);
      toast.error(why);
      return;
    }
    const res = await createDocumentAction(formData);
    if (res.ok) {
      toast.success(
        `${isForm ? "Form & Request" : "Document"} added successfully.`,
      );
      setAudience("");
      setKidIds([]);
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      await queryClient.invalidateQueries({ queryKey: ["documents"] });
      onOpenChange(false);
    } else {
      setError(res.error);
      toast.error(res.error);
    }
  });

  return (
    <Dialog
      open={open}
      /* Cancel is already refused while the upload is in flight; Escape and
         the backdrop were not, so a document could be sent into a panel that
         had closed under it. A chosen file and a chosen audience are work
         too. */
      onOpenChange={(next, details) =>
        handleCloseRequest(next, details, {
          close: () => onOpenChange(false),
          hasUnsavedWork: Boolean(file || audience || kidIds.length > 0),
          isBusy: isPending,
        })
      }
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isForm ? "Send a form" : "Add a document"}</DialogTitle>
          <DialogDescription>
            Choose who it is for and attach the file.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Three choices, shown rather than hidden in a menu. */}
          <div className="space-y-1.5">
            <Label>
              Who it is for <span className="text-destructive">*</span>
            </Label>
            <div className="flex flex-wrap gap-2">
              {choices.map((option) => {
                const on = audienceValue === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      setAudience(option.value);
                      setError(null);
                    }}
                    aria-pressed={on}
                    className={cn(
                      "h-9 rounded-control border px-3.5 text-[14px] font-bold transition-colors",
                      on
                        ? "border-danger-soft bg-danger-soft text-danger-foreground"
                        : "border-border text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Named children only make sense when the audience is students. */}
          {isForStudents ? (
            <div className="space-y-2">
              <Label>Students</Label>
              <FormSelect
                value=""
                onChange={(value) => {
                  const id = Number(value);
                  if (id && !kidIds.includes(id)) setKidIds([...kidIds, id]);
                }}
                options={kidOptions.filter(
                  (opt) => !kidIds.includes(Number(opt.value)),
                )}
                placeholder="Everyone"
                className="w-full"
              />
              {kidIds.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {kidIds.map((id) => {
                    const name =
                      kidOptions.find((o) => Number(o.value) === id)?.label ??
                      `#${id}`;
                    return (
                      <span
                        key={id}
                        className="inline-flex items-center gap-1.5 rounded-chip border border-border px-2.5 py-1 text-xs font-semibold"
                      >
                        {name}
                        <button
                          type="button"
                          onClick={() =>
                            setKidIds(kidIds.filter((k) => k !== id))
                          }
                          aria-label={`Remove ${name}`}
                          className="text-muted-foreground transition-colors hover:text-destructive"
                        >
                          <X className="size-3.5" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              ) : null}
              <p className="text-[12px] text-muted-foreground">
                Leave empty to send it to every student you can choose from.
              </p>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label>
              File <span className="text-destructive">*</span>
            </Label>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
            />
            {file ? (
              <div className="flex h-10 items-center gap-2.5 rounded-control border border-border px-3.5">
                <Paperclip className="size-4 shrink-0 text-muted-foreground" />
                <span className="flex-1 truncate text-sm font-semibold">
                  {file.name}
                </span>
                <button
                  type="button"
                  aria-label="Remove file"
                  className="text-muted-foreground transition-colors hover:text-destructive"
                  onClick={() => {
                    setFile(null);
                    if (fileRef.current) fileRef.current.value = "";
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
                <Upload className="size-4" />
                Choose a file
              </Button>
            )}
            <p className="text-[12px] text-muted-foreground">
              A PDF, 3 Mb or less.
            </p>
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button type="button" onClick={submit} disabled={isPending}>
            {isPending ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : null}
            Submit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
