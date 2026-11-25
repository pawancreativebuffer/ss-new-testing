"use client";

/**
 * "New Message" broadcast composer (legacy `sendMessageBroadcast` "Send Message" modal). Pick one or
 * more students (or "All"), type a message and/or attach a file, and send it to every selected
 * student's group at once. Students are teacher-scoped to their room (legacy `$kids`); School Admins
 * see all. Mirrors the legacy multi-select + message + file form.
 */
import { useState } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";

import { getInitials } from "@/lib/format";
import { uploadFailure, uploadToS3 } from "@/lib/upload";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, useOnce, usePaginatedList } from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { broadcastMessageAction, listGroupStudentsAction } from "../actions";
import type { ChatType, StudentListItem } from "../types";

export function NewConversationDialog({
  open,
  chatType,
  onOpenChange,
  onSent,
}: {
  open: boolean;
  chatType: ChatType;
  onOpenChange: (open: boolean) => void;
  onSent: () => void;
}) {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [all, setAll] = useState(false);
  const [message, setMessage] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const list = usePaginatedList<StudentListItem, Record<string, never>>({
    queryKey: ["conversations", "new-message-students"],
    initialFilters: {},
    fetcher: ({ page, pageSize, search }) =>
      listGroupStudentsAction({ page, pageSize, search }),
  });

  const reset = () => {
    setSelected(new Set());
    setAll(false);
    setMessage("");
    setFile(null);
  };

  const close = () => {
    reset();
    onOpenChange(false);
  };

  const toggle = (kidId: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(kidId)) next.delete(kidId);
      else next.add(kidId);
      return next;
    });

  /* Every complaint this form has, by the field it belongs to. */
  const [errors, setErrors] = useState<Record<string, string>>({});
  const hasTarget = all || selected.size > 0;
  const hasContent = message.trim().length > 0 || file != null;

  /* A broadcast is one shot: pressed twice it would reach every selected
     family twice over, and there is no taking it back. */
  const [onSubmit, isSending] = useOnce(async () => {
    const found: Record<string, string> = {};
    if (!hasTarget) found.students = "Choose who this goes to.";
    if (!hasContent) found.message = "Write a message, or attach a file.";

    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const fd = new FormData();
    fd.set("chat_type", chatType);
    if (all) fd.append("kid_ids", "all");
    else selected.forEach((id) => fd.append("kid_ids", String(id)));
    if (message.trim()) fd.set("message", message.trim());
    if (file) {
      /* A refused attachment used to be caught by nobody, so the panel sat
         spinning and the message went to no one. */
      try {
        fd.set("file_key", await uploadToS3(file, { category: "message" }));
      } catch (uploadError) {
        toast.error(uploadFailure(uploadError));
        return;
      }
    }

    const res = await broadcastMessageAction(fd);
    if (res.ok) {
      toast.success(
        `Message sent to ${res.sent} ${res.sent === 1 ? "student" : "students"}.`,
      );
      close();
      onSent();
    } else {
      toast.error(res.error);
    }
  });

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(o) : close())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Send Message</DialogTitle>
          <DialogDescription>
            Broadcast to the selected students&apos;{" "}
            {chatType === "office" ? "Office" : "Classroom"} groups.
          </DialogDescription>
        </DialogHeader>

        {/* Student multi-select (legacy `kid_ids[]` with an "All" option) */}
        <div className="space-y-2">
          <Label>Select Student</Label>
          <FieldError>{errors.students}</FieldError>
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={list.searchInput}
              onChange={(e) => list.setSearchInput(e.target.value)}
              placeholder="Search students…"
              className="pl-8"
              disabled={all}
            />
          </div>

          <label className="flex items-center gap-2 rounded-md border px-2 py-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={all}
              onChange={(e) => setAll(e.target.checked)}
            />
            All students
          </label>

          <div className="max-h-56 space-y-1 overflow-y-auto">
            {list.rows.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">
                No students found.
              </p>
            ) : (
              list.rows.map((s) => (
                <label
                  key={s.kid_id}
                  className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-muted/60"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={all || selected.has(s.kid_id)}
                    disabled={all}
                    onChange={() => toggle(s.kid_id)}
                  />
                  <Avatar className="size-8 shrink-0">
                    {s.image_url ? (
                      <AvatarImage src={s.image_url} alt={s.name ?? ""} />
                    ) : null}
                    <AvatarFallback>{getInitials(s.name)}</AvatarFallback>
                  </Avatar>
                  <span className="truncate text-sm font-medium">
                    {s.name ?? "—"}
                  </span>
                </label>
              ))
            )}
          </div>

          {list.totalPages > 1 && !all ? (
            <div className="flex items-center justify-between gap-2 text-xs">
              <Button
                variant="outline"
                size="sm"
                disabled={list.page <= 1}
                onClick={() => list.goToPage(list.page - 1)}
              >
                Prev
              </Button>
              <span className="text-muted-foreground">
                {list.page} / {list.totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={list.page >= list.totalPages}
                onClick={() => list.goToPage(list.page + 1)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </div>

        {/* Message + attachment (legacy textarea + file) */}
        <div className="space-y-2">
          <Label htmlFor="broadcast-message">Message</Label>
          <Textarea
            id="broadcast-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={4}
            placeholder="Type your message…"
            aria-invalid={!!errors.message}
          />
          <FieldError>{errors.message}</FieldError>
        </div>
        <div className="space-y-2">
          <Label htmlFor="broadcast-file">Upload File</Label>
          <Input
            id="broadcast-file"
            type="file"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={isSending}>
            Cancel
          </Button>
          <Button onClick={onSubmit} disabled={isSending}>
            {isSending ? "Sending…" : "Submit"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
