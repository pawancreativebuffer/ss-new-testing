"use client";

/**
 * Create a post: pick a student, write a caption, and upload one or more media files. Mirrors
 * the legacy two-step flow (`postMediaStore` per file → `storePost` with the media ids).
 */
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, Globe2, Loader2, Lock, Video } from "lucide-react";
import { toast } from "sonner";

import { uploadToS3 } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormSelect, useOnce } from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  createPostAction,
  mediaStudentOptionsAction,
  uploadMediaAction,
} from "../actions";

export function CreatePostDialog({
  open,
  onOpenChange,
  presetStudent,
  /**
   * True for the office, who may also post to the whole school.
   *
   * A teacher's post always belongs to the child it is about; a school-wide
   * post reaches every family at once, which is the office's call to make. The
   * server refuses anybody else who tries, so the choice is not even shown.
   */
  canPostSchoolWide = false,
  /**
   * Take this post and send it — the wall's way.
   *
   * Given one, the dialog stops uploading anything itself: it checks the form,
   * hands the post over and closes, and the wall shows it in place with its own
   * progress on the picture. Without one it uploads here as it always has,
   * which is what the student row still wants.
   */
  onSubmitDraft,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When opened from a student row, the student is fixed (legacy "Add Media"). */
  presetStudent?: { id: number; name: string | null };
  canPostSchoolWide?: boolean;
  onSubmitDraft?: (draft: {
    studentId?: number;
    description: string;
    files: File[];
  }) => void;
}) {
  const queryClient = useQueryClient();
  const [studentId, setStudentId] = useState(
    presetStudent ? String(presetStudent.id) : "",
  );
  const [description, setDescription] = useState("");
  /** "student" = one child's family; "school" = everyone at the school. */
  const [audience, setAudience] = useState<"student" | "school">("student");
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Photo vs Video upload (legacy "Create Post" tabs) — drives the picker's accepted types.
  const [mediaType, setMediaType] = useState<"photo" | "video">("photo");
  const [fileNames, setFileNames] = useState<string[]>([]);

  /** Switch mode and immediately open the file picker constrained to the chosen media type. */
  const pick = (type: "photo" | "video") => {
    setMediaType(type);
    const input = fileRef.current;
    if (!input) return;
    input.accept = type === "photo" ? "image/*" : "video/*";
    input.multiple = type === "photo";
    input.value = "";
    setFileNames([]);
    input.click();
  };

  const onFilesChange = () => {
    const files = fileRef.current?.files;
    setFileNames(files ? Array.from(files).map((f) => f.name) : []);
  };

  const { data: students = [] } = useQuery({
    queryKey: ["media", "student-options"],
    queryFn: () => mediaStudentOptionsAction(),
    enabled: open && !presetStudent,
  });

  const isSchoolWide = canPostSchoolWide && audience === "school";

  const [submit, isPending] = useOnce(async () => {
    const files = fileRef.current?.files;
    if (!isSchoolWide && !studentId) {
      setError("Choose a student.");
      return;
    }
    if (!files || files.length === 0) {
      setError("Choose at least one file.");
      return;
    }
    setError(null);

    /* Handed to the wall, which shows it going up. */
    if (onSubmitDraft) {
      onSubmitDraft({
        ...(isSchoolWide ? {} : { studentId: Number(studentId) }),
        description,
        files: Array.from(files),
      });
      setStudentId(presetStudent ? String(presetStudent.id) : "");
      setDescription("");
      setFileNames([]);
      setMediaType("photo");
      if (fileRef.current) fileRef.current.value = "";
      onOpenChange(false);
      return;
    }

    // Upload each file, collecting the media ids, then create the post.
    const ids: number[] = [];
    for (const file of Array.from(files)) {
      const fd = new FormData();
      // A school-wide post is about no child, so there is none to name.
      if (!isSchoolWide) fd.set("student_id", studentId);
      /*
       * Straight to S3 — a school video has no business passing through the
       * app server on its way to the bucket.
       *
       * A refused file used to throw out of here and be caught by nobody:
       * the dialog sat there with the button spinning and no word of what had
       * gone wrong, whether it was too large or the upload itself had failed.
       * Whichever file it was is named, because a post can carry several.
       */
      try {
        fd.set("file_key", await uploadToS3(file, { category: "media" }));
      } catch (uploadError) {
        const why =
          uploadError instanceof Error
            ? uploadError.message
            : "It could not be uploaded.";
        setError(`${file.name}: ${why}`);
        toast.error(why);
        return;
      }
      const res = await uploadMediaAction(fd);
      if (res.ok && res.id) ids.push(res.id);
    }
    if (ids.length === 0) {
      setError("That upload did not finish. Please try again.");
      return;
    }
    const res = await createPostAction({
      ...(isSchoolWide ? {} : { student_id: Number(studentId) }),
      description: description || null,
      ids,
    });
    if (res.ok) {
      toast.success("Post created.");
      setStudentId("");
      setDescription("");
      setFileNames([]);
      setMediaType("photo");
      if (fileRef.current) fileRef.current.value = "";
      await queryClient.invalidateQueries({ queryKey: ["media"] });
      onOpenChange(false);
    } else {
      setError(res.error);
      toast.error(res.error);
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New post</DialogTitle>
          <DialogDescription>
            Share photos or media for a student.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {canPostSchoolWide && !presetStudent ? (
            <div className="space-y-1.5">
              <Label>Who is it for</Label>
              <div className="grid grid-cols-2 gap-3">
                <AudienceButton
                  icon={<Lock className="size-4" />}
                  label="One child"
                  hint="Their family only"
                  active={audience === "student"}
                  onClick={() => setAudience("student")}
                />
                <AudienceButton
                  icon={<Globe2 className="size-4" />}
                  label="Whole school"
                  hint="Every family sees it"
                  active={audience === "school"}
                  onClick={() => setAudience("school")}
                />
              </div>
            </div>
          ) : null}

          {isSchoolWide ? null : (
            <div className="space-y-1.5">
              <Label>
                Student <span className="text-destructive">*</span>
              </Label>
              {presetStudent ? (
                <Input value={presetStudent.name ?? "-"} disabled readOnly />
              ) : (
                <FormSelect
                  value={studentId}
                  onChange={setStudentId}
                  options={students}
                  placeholder="Select a student"
                />
              )}
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="post-desc">Caption</Label>
            <Textarea
              id="post-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
            />
          </div>
          <div className="space-y-2">
            <Label>
              Media <span className="text-destructive">*</span>
            </Label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => pick("photo")}
                className={cn(
                  "flex flex-col items-center justify-center gap-1.5 rounded-lg border p-4 text-sm font-medium transition-colors",
                  mediaType === "photo"
                    ? "border-primary bg-primary/5 text-primary"
                    : "border-border text-muted-foreground hover:bg-muted/50",
                )}
              >
                <Camera className="size-5" /> Photos
              </button>
              <button
                type="button"
                onClick={() => pick("video")}
                className={cn(
                  "flex flex-col items-center justify-center gap-1.5 rounded-lg border p-4 text-sm font-medium transition-colors",
                  mediaType === "video"
                    ? "border-indigo-500 bg-indigo-500/5 text-indigo-500"
                    : "border-border text-muted-foreground hover:bg-muted/50",
                )}
              >
                <Video className="size-5" /> Video
              </button>
            </div>
            <input
              id="post-files"
              type="file"
              multiple
              accept="image/*"
              ref={fileRef}
              onChange={onFilesChange}
              className="sr-only"
            />
            {fileNames.length > 0 ? (
              <ul className="space-y-1 rounded-md border bg-muted/40 p-2 text-xs text-muted-foreground">
                {fileNames.map((n, i) => (
                  <li key={`${n}-${i}`} className="truncate">
                    {n}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">
                {mediaType === "photo"
                  ? "Tap Photos to choose one or more images."
                  : "Tap Video to choose a video."}
              </p>
            )}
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
            Post
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One of the two audiences a post can have. */
function AudienceButton({
  icon,
  label,
  hint,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  hint: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-lg border p-3 text-left transition-colors",
        active
          ? "border-primary bg-primary/5"
          : "border-border hover:bg-muted/50",
      )}
    >
      <span
        className={cn(
          "flex items-center gap-1.5 text-sm font-semibold",
          active ? "text-primary" : "text-foreground",
        )}
      >
        {icon}
        {label}
      </span>
      <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>
    </button>
  );
}
