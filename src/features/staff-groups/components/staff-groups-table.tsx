"use client";

/**
 * Group Messages (legacy `MessageController` index — Group tab). Staff groups on the shared
 * ServerDataTable with the legacy columns: Group Name (avatar + name) · Last Message (text + red
 * "Name (Role)") · Last Activity (relative) · Status (ticks) · Action (edit). Toolbar buttons "New
 * Message" + "Create Group" mirror the legacy. Clicking a row opens the group chat. Create/edit
 * picks teachers (admins auto-added); delete removes the group. Last message comes from Firestore.
 */
import { useMemo, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCheck,
  Circle,
  Loader2,
  MessageSquarePlus,
  Pencil,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { OFFICE_ROLES, type Role } from "@/config/constants";
import { formatRelative } from "@/lib/format";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ServerDataTable, useOnce, type DataColumn } from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  createStaffGroupAction,
  listStaffGroupsAction,
  staffMemberOptionsAction,
  updateStaffGroupAction,
} from "../actions";
import type { StaffGroupItem } from "../types";

// Lazy-loaded modal: shipped in its own client chunk, fetched on demand instead of in the parent's bundle.
const StaffGroupChatDialog = dynamic(() =>
  import("./staff-group-chat-dialog").then((m) => m.StaffGroupChatDialog),
);

export function StaffGroupsTable() {
  const { user } = useAuth();
  /* Starting, renaming or deleting a group is the office's — as on the app —
     so none of it is offered to anybody else, who would only be refused. They
     still read and write in the groups they are in. */
  const isOffice = OFFICE_ROLES.includes(user?.role as Role);
  const queryClient = useQueryClient();
  const [openChat, setOpenChat] = useState<StaffGroupItem | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StaffGroupItem | null>(null);
  const [name, setName] = useState("");
  const [teacherIds, setTeacherIds] = useState<string[]>([]);
  const [isPending, start] = useTransition();

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const {
    data: groups = [],
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["staff-groups"],
    queryFn: () => listStaffGroupsAction(),
  });
  const { data: options = [] } = useQuery({
    queryKey: ["staff-groups", "member-options"],
    queryFn: () => staffMemberOptionsAction(),
    enabled: formOpen,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["staff-groups"] });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? groups.filter((g) => g.name.toLowerCase().includes(q)) : groups;
  }, [groups, search]);

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setTeacherIds([]);
    setFormOpen(true);
  };
  const openEdit = (g: StaffGroupItem) => {
    setEditing(g);
    setName(g.name);
    setTeacherIds(
      g.members.filter((m) => !m.is_admin).map((m) => String(m.staff_id)),
    );
    setFormOpen(true);
  };

  const submit = () =>
    start(async () => {
      const payload = { name, teacher_ids: teacherIds.map(Number) };
      const res = editing
        ? await updateStaffGroupAction({ ...payload, id: editing.id })
        : await createStaffGroupAction(payload);
      if (res.ok) {
        toast.success(editing ? "Group updated." : "Group created.");
        setFormOpen(false);
        await invalidate();
      } else {
        toast.error(res.error);
      }
    });

  const [saveGroup] = useOnce(submit);

  const columns: DataColumn<StaffGroupItem>[] = [
    {
      id: "name",
      header: "Group Name",
      cell: (g) => (
        <div className="flex items-center gap-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Users className="size-4" />
          </span>
          <span className="font-medium">{g.name}</span>
        </div>
      ),
    },
    {
      id: "last_message",
      header: "Last Message",
      cell: (g) =>
        g.last_message ? (
          <div className="max-w-md">
            <div className="truncate" title={g.last_message}>
              {g.last_message}
            </div>
            {g.last_sender_name ? (
              <div className="text-xs text-primary">
                {g.last_sender_name} ({g.last_sender_label ?? "Staff"})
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
      cell: (g) =>
        g.last_activity ? (
          <span className="font-medium">{formatRelative(g.last_activity)}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      id: "status",
      header: "Status",
      cell: (g) =>
        g.status === "unread" ? (
          <Circle className="size-3 fill-destructive text-destructive" />
        ) : g.status === "seen" ? (
          <CheckCheck className="size-4 text-success" />
        ) : g.status === "delivered" ? (
          <CheckCheck className="size-4 text-muted-foreground" />
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (g) =>
        isOffice ? (
          <Button
            variant="soft-success"
            size="icon"
            className="size-8 rounded-chip"
            title="Edit"
            onClick={(e) => {
              e.stopPropagation();
              openEdit(g);
            }}
          >
            <Pencil className="size-4" />
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      {isOffice ? (
        <div className="flex justify-end gap-2">
          <Button size="sm" onClick={openCreate}>
            <Users className="size-4" /> Create Group
          </Button>
          <Button size="sm" variant="outline" onClick={openCreate}>
            <MessageSquarePlus className="size-4" /> New Message
          </Button>
        </div>
      ) : null}

      <ServerDataTable
        columns={columns}
        rows={rows}
        rowKey={(g) => g.id}
        onRowClick={(g) => setOpenChat(g)}
        isFetching={isFetching}
        isError={isError}
        onRetry={() => void refetch()}
        emptyMessage="No groups yet."
        searchValue={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Search Group"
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

      <StaffGroupChatDialog
        group={openChat}
        onOpenChange={(o) => !o && setOpenChat(null)}
      />

      {/* Create / edit dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Group" : "Create Group"}</DialogTitle>
            <DialogDescription>
              School Admins are added automatically. Pick the teachers to
              include.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="sg-name">
                Group Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="sg-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sg-teachers">Staff</Label>
              <select
                id="sg-teachers"
                multiple
                value={teacherIds}
                onChange={(e) =>
                  setTeacherIds(
                    [...e.target.selectedOptions].map((o) => o.value),
                  )
                }
                className="h-40 w-full rounded-md border bg-transparent px-2 py-1 text-sm"
              >
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                Hold Ctrl/Cmd to select multiple.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setFormOpen(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={saveGroup}
              disabled={isPending || !name.trim()}
            >
              {isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
