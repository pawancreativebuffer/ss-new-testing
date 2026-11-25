"use client";

/**
 * Messages contact list (legacy `MessageController` index — Staff & Admin tabs). A table on the
 * shared ServerDataTable with the legacy columns verbatim: Staff Name (avatar + name) · Last
 * Message (text + red "Name (Role)" sender line) · Last Activity (relative) · Status (unread dot /
 * delivered ticks). Search + "New Message" mirror the legacy toolbar. Clicking a row opens the 1:1
 * chat. Data comes from MySQL `messages`; the list is paged client-side (legacy parity).
 */
import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useQuery } from "@tanstack/react-query";
import { CheckCheck, Circle, MessageSquarePlus } from "lucide-react";
import { toast } from "sonner";

import { formatRelative, getInitials } from "@/lib/format";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ServerDataTable, type DataColumn } from "@/shared/ui";

import { listChatContactsAction } from "../actions";
import { openDirectChatAction } from "../chat-actions";
import type { ContactItem } from "../types";

// Lazy-loaded: shipped in its own client chunk, fetched on demand instead of in the parent's bundle.
const DirectChatDialog = dynamic(() =>
  import("./direct-chat-dialog").then((m) => m.DirectChatDialog),
);
// Lazy-loaded: shipped in its own client chunk, fetched on demand instead of in the parent's bundle.
const NewDirectMessageDialog = dynamic(() =>
  import("./new-direct-message-dialog").then((m) => m.NewDirectMessageDialog),
);

export function MessagesContactTable({
  audience,
  nameHeader = "Staff Name",
  searchPlaceholder = "Search Staff",
  emptyLabel = "No results found.",
}: {
  audience: "staff" | "admin";
  nameHeader?: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
}) {
  const [openChat, setOpenChat] = useState<ContactItem | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // The existing chats come back in one query (Firestore); page + filter on the client.
  const {
    data: contacts = [],
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["messages", "chat-contacts", audience],
    queryFn: () => listChatContactsAction(audience),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? contacts.filter((c) => (c.name ?? "").toLowerCase().includes(q))
      : contacts;
  }, [contacts, search]);

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const onSearchChange = (v: string) => {
    setSearch(v);
    setPage(1);
  };

  const columns: DataColumn<ContactItem>[] = useMemo(
    () => [
      {
        id: "name",
        header: nameHeader,
        cell: (c) => (
          <div className="flex items-center gap-2">
            <Avatar className="size-9 shrink-0">
              {c.image_url ? (
                <AvatarImage src={c.image_url} alt={c.name ?? ""} />
              ) : null}
              <AvatarFallback>{getInitials(c.name)}</AvatarFallback>
            </Avatar>
            <span className="font-medium">{c.name ?? "—"}</span>
          </div>
        ),
      },
      {
        id: "last_message",
        header: "Last Message",
        cell: (c) =>
          c.last_message ? (
            <div className="max-w-md">
              <div className="truncate" title={c.last_message}>
                {c.last_message}
              </div>
              {c.last_sender_name ? (
                <div className="text-xs text-primary">
                  {c.last_sender_name} ({c.last_sender_label ?? "Staff"})
                </div>
              ) : null}
            </div>
          ) : (
            <span className="text-muted-foreground">No messages yet</span>
          ),
      },
      {
        id: "last_activity",
        header: "Last Activity",
        cell: (c) =>
          c.last_message_at ? (
            <span className="font-medium">
              {formatRelative(c.last_message_at)}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
      {
        id: "status",
        header: "Status",
        cell: (c) =>
          c.status === "unread" ? (
            <Circle className="size-3 fill-destructive text-destructive" />
          ) : c.status === "seen" ? (
            <CheckCheck className="size-4 text-success" />
          ) : c.status === "delivered" ? (
            <CheckCheck className="size-4 text-muted-foreground" />
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
    ],
    [nameHeader],
  );

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setShowNew(true)}>
          <MessageSquarePlus className="size-4" /> New Message
        </Button>
      </div>

      <ServerDataTable
        columns={columns}
        rows={rows}
        rowKey={(c) => c.user_id}
        onRowClick={(c) => setOpenChat(c)}
        isFetching={isFetching}
        isError={isError}
        onRetry={() => void refetch()}
        emptyMessage={emptyLabel}
        searchValue={search}
        onSearchChange={onSearchChange}
        searchPlaceholder={searchPlaceholder}
        page={safePage}
        totalPages={totalPages}
        total={total}
        indexOffset={(safePage - 1) * pageSize}
        onPageChange={setPage}
        pageSize={pageSize}
        onPageSizeChange={(s) => {
          setPageSize(s);
          setPage(1);
        }}
      />

      <DirectChatDialog
        contact={openChat}
        audience={audience}
        onOpenChange={(o) => !o && setOpenChat(null)}
      />
      <NewDirectMessageDialog
        open={showNew}
        audience={audience}
        onOpenChange={setShowNew}
        onPick={async (c) => {
          // Find-or-create the Firestore chat doc, then open it (legacy `createNewChat`).
          const docId = await openDirectChatAction(audience, c.user_id);
          if (!docId) {
            /* The picker stays up: nothing was started, so the only thing left
               to do is pick again. */
            toast.error(
              "We could not start that conversation. Please try again.",
            );
            return;
          }
          setShowNew(false);
          setOpenChat({ ...c, chat_doc_id: docId });
        }}
      />
    </div>
  );
}
