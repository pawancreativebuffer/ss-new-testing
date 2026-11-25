"use client";

/**
 * Who has signed a document, and the copy each of them sent back.
 *
 * The app's list, not the dashboard's table: a panel is one column wide, and
 * five columns in it meant reading the last two through a scrollbar. Each
 * signer is a card — the person, who the form was about, when, and a button
 * for the file they returned.
 */
import { useQuery } from "@tanstack/react-query";
import { Paperclip } from "lucide-react";

import { getInitials } from "@/lib/format";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { getDocumentDetailAction } from "../actions";

export function ApprovalListDialog({
  documentId,
  open,
  onOpenChange,
}: {
  documentId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data, isFetching } = useQuery({
    queryKey: ["documents", "detail", documentId],
    queryFn: () => getDocumentDetailAction(documentId as number),
    enabled: open && documentId !== null,
  });

  const signers = data?.signers ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Signed · {signers.length}</DialogTitle>
          <DialogDescription>
            People who have signed this document.
          </DialogDescription>
        </DialogHeader>

        {isFetching ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Loading…
          </p>
        ) : signers.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Nobody has signed this yet.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {signers.map((s) => (
              <li
                key={s.id}
                className="rounded-control border border-border px-3.5 py-3"
              >
                <div className="flex items-center gap-2.5">
                  <Avatar className="size-9">
                    {s.image_url ? (
                      <AvatarImage
                        src={s.image_url}
                        alt={s.guardian_name ?? ""}
                      />
                    ) : null}
                    <AvatarFallback className="text-xs">
                      {getInitials(s.guardian_name ?? s.student_name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">
                      {s.guardian_name ?? s.student_name ?? "Signed"}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {s.student_name ? `${s.student_name} · ` : ""}
                      {s.created_at ?? "—"}
                    </p>
                    {s.guardian_email ? (
                      <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                        {s.guardian_email}
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* The copy this person sent back. */}
                {s.signed_url ? (
                  <Button
                    variant="outline"
                    className="mt-3 w-full"
                    render={
                      <a
                        href={s.signed_url}
                        target="_blank"
                        rel="noopener noreferrer"
                      />
                    }
                  >
                    <Paperclip className="size-4" />
                    Open signed file{s.size ? ` · ${s.size}` : ""}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
