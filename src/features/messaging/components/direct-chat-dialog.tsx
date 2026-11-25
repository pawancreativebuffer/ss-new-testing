"use client";

/**
 * Staff / Admin 1:1 chat in a dialog — opened from a Messages contact-table row. The legacy keeps
 * these chats in Firestore (`chat-dev` / `admin-chat-dev`), so the thread reads/writes Firestore
 * via the shared `ChatThread` keyed by the contact's chat document id.
 */
import { getInitials } from "@/lib/format";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import type { ContactItem } from "../types";
import { ChatThread } from "./chat-thread";

export function DirectChatDialog({
  contact,
  audience,
  onOpenChange,
}: {
  contact: ContactItem | null;
  audience: "staff" | "admin";
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={contact != null} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[34rem] flex-col gap-0 p-0">
        <DialogHeader className="flex-row items-center gap-3 space-y-0 border-b p-3">
          <Avatar className="size-9">
            {contact?.image_url ? (
              <AvatarImage src={contact.image_url} alt={contact.name ?? ""} />
            ) : null}
            <AvatarFallback>{getInitials(contact?.name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <DialogTitle className="truncate text-sm">
              {contact?.name ?? "—"}
            </DialogTitle>
            <p className="text-xs text-muted-foreground">
              {contact?.role_name}
            </p>
          </div>
        </DialogHeader>

        <ChatThread
          key={contact?.chat_doc_id ?? "none"}
          kind={audience}
          docId={contact?.chat_doc_id ?? null}
          receiverId={contact?.user_id}
          className="flex-1"
        />
      </DialogContent>
    </Dialog>
  );
}
