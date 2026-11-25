"use client";

/**
 * "New Message" picker (legacy `openMessageModal`) — search the audience and pick a contact to
 * open a 1:1 chat with. Reuses the same contact source as the Messages table.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";

import { getInitials } from "@/lib/format";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { useOnce } from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { listContactsAction } from "../actions";
import type { ContactItem } from "../types";

export function NewDirectMessageDialog({
  open,
  audience,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  audience: "staff" | "admin";
  onOpenChange: (open: boolean) => void;
  onPick: (contact: ContactItem) => void | Promise<void>;
}) {
  const [search, setSearch] = useState("");
  /* Starting a conversation leaves the picker standing until the chat answers,
     so the names go quiet together rather than being pressed again. */
  const [pick, isPicking] = useOnce(onPick);
  // List ALL messageable users (not just existing chats) so a new conversation can be started.
  const { data: contacts = [] } = useQuery({
    queryKey: ["messages", "all-contacts", audience],
    queryFn: () => listContactsAction(audience),
    enabled: open,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? contacts.filter((c) => (c.name ?? "").toLowerCase().includes(q))
      : contacts;
    // Surface never-messaged contacts too: sort by name for the picker.
    return [...list].sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
  }, [contacts, search]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New Message</DialogTitle>
          <DialogDescription>
            Pick {audience === "admin" ? "an admin" : "a staff member"} to start
            a conversation.
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search…"
            className="pl-8"
          />
        </div>

        <div className="max-h-80 space-y-1 overflow-y-auto">
          {filtered.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">
              No contacts found.
            </p>
          ) : (
            filtered.map((c) => (
              <button
                key={c.user_id}
                type="button"
                onClick={() => pick(c)}
                disabled={isPicking}
                className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-muted/60 disabled:opacity-60"
              >
                <Avatar className="size-8 shrink-0">
                  {c.image_url ? (
                    <AvatarImage src={c.image_url} alt={c.name ?? ""} />
                  ) : null}
                  <AvatarFallback>{getInitials(c.name)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">
                    {c.name ?? "—"}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {c.role_name}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
