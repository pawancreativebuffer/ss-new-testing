"use client";

/**
 * Parent Messaging (legacy `ConversationController@index`, CLAUDE.md §6, Phase 7b). A tabbed
 * contact list — School Messages (group_type 1) and, for School Admins, Office Messages (2) — on
 * the shared ServerDataTable. Columns reproduce the legacy table verbatim: Student Name (avatar +
 * name) · Last Message (text + sender "(Admin/Parent)") · Last Activity (relative) · Status
 * (unread dot / delivered ticks). Clicking a row opens the kid's group chat; "+ New Message" opens
 * the same chat after picking a student. Last-message data comes from Firestore.
 */
import { useState } from "react";
import dynamic from "next/dynamic";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCheck, Circle, MessageSquarePlus } from "lucide-react";

import { OFFICE_ROLES, type Role } from "@/config/constants";
import { formatRelative, getInitials } from "@/lib/format";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ServerDataTable,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { listContactsAction } from "../actions";
import type { ChatType, ConversationContactRow } from "../types";

// Lazy-loaded: shipped in its own client chunk, fetched on demand instead of in the parent's bundle.
const ConversationChatPanel = dynamic(() =>
  import("./conversation-chat-panel").then((m) => m.ConversationChatPanel),
);
// Lazy-loaded: shipped in its own client chunk, fetched on demand instead of in the parent's bundle.
const NewConversationDialog = dynamic(() =>
  import("./new-conversation-dialog").then((m) => m.NewConversationDialog),
);

export function ConversationsView() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canSeeOffice = OFFICE_ROLES.includes(user?.role as Role);
  const [open, setOpen] = useState<ConversationContactRow | null>(null);
  const [showNew, setShowNew] = useState(false);
  /* Sending is Write on Messages for a written role; Read only looks. */
  const canSend = useCan("messages", "write") ?? true;

  const list = usePaginatedList<
    ConversationContactRow,
    { chat_type: ChatType }
  >({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["conversations", "contacts"],
    pageSize: 20,
    initialFilters: { chat_type: "school" },
    fetcher: ({ page, pageSize, search, chat_type }) =>
      listContactsAction({ page, pageSize, search, chat_type }),
  });
  const chatType = list.filters.chat_type;

  const columns: DataColumn<ConversationContactRow>[] = [
    {
      id: "student",
      header: "Student Name",
      cell: (r) => (
        <div className="flex items-center gap-2">
          <Avatar className="size-9 shrink-0">
            {r.student_image_url ? (
              <AvatarImage
                src={r.student_image_url}
                alt={r.student_name ?? ""}
              />
            ) : null}
            <AvatarFallback>{getInitials(r.student_name)}</AvatarFallback>
          </Avatar>
          <span className="font-medium">{r.student_name ?? "—"}</span>
        </div>
      ),
    },
    {
      id: "last_message",
      header: "Last Message",
      cell: (r) =>
        r.last_message || r.last_sender_name ? (
          <div className="max-w-md">
            <div className="truncate" title={r.last_message ?? ""}>
              {r.last_message ?? "—"}
            </div>
            {r.last_sender_name ? (
              <div className="text-xs text-primary">
                {r.last_sender_name} ({r.last_sender_role ?? "Parent"})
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
      cell: (r) =>
        r.last_activity ? (
          <span className="font-medium">{formatRelative(r.last_activity)}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      id: "status",
      header: "Status",
      cell: (r) =>
        r.status === "unread" ? (
          <Circle className="size-3 fill-destructive text-destructive" />
        ) : r.status === "seen" ? (
          <CheckCheck className="size-4 text-success" />
        ) : r.status === "delivered" ? (
          <CheckCheck className="size-4 text-muted-foreground" />
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          value={chatType}
          onValueChange={(v) => list.setFilter("chat_type", v as ChatType)}
        >
          <TabsList>
            <TabsTrigger value="school">Classroom Messages</TabsTrigger>
            {canSeeOffice ? (
              <TabsTrigger value="office">Office Messages</TabsTrigger>
            ) : null}
          </TabsList>
        </Tabs>
        {canSend ? (
          <Button size="sm" onClick={() => setShowNew(true)}>
            <MessageSquarePlus className="size-4" /> New Message
          </Button>
        ) : null}
      </div>

      <p className="text-sm text-muted-foreground">
        {chatType === "office"
          ? "Office Messages (Administration-to-Family Messaging)"
          : "Classroom Messages (Classroom-to-Family Messaging)"}
      </p>

      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.kid_id}
        onRowClick={(r) => setOpen(r)}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No results found."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search students…"
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
        sort={list.sort}
        onToggleSort={list.toggleSort}
      />

      {/* Row → group chat */}
      <Dialog open={open != null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{open?.student_name ?? "Conversation"}</DialogTitle>
          </DialogHeader>
          {open ? (
            <ConversationChatPanel kidId={open.kid_id} chatType={chatType} />
          ) : null}
        </DialogContent>
      </Dialog>

      {/* New Message → broadcast to selected students' groups (legacy Send Message modal) */}
      <NewConversationDialog
        open={showNew}
        chatType={chatType}
        onOpenChange={setShowNew}
        onSent={() =>
          queryClient.invalidateQueries({
            queryKey: ["conversations", "contacts"],
          })
        }
      />
    </div>
  );
}
