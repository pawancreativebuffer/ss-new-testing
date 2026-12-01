"use client";

/**
 * Rooms list — mirrors the legacy `RoomController` DataTable (CLAUDE.md §4) on the shared
 * ServerDataTable, with Active / Inactive tabs.
 *
 * Columns: Sr No. · Room Name · Room Type · Age Range · Assigned Students · Capacity ·
 * Action. Active rows: View · Edit · Deactivate. Inactive rows: Activate. Edit/Deactivate/
 * Activate follow the legacy rule (hidden from plain Teachers); the Inactive tab is School
 * Admin only.
 */
import { useState, useTransition } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, History, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import type { ExportDataset } from "@/lib/export";
import { cn } from "@/lib/utils";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ServerDataTable,
  useOnce,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import {
  activateRoomAction,
  deactivateRoomAction,
  exportRoomsAction,
  listRoomsAction,
} from "../actions";
import type { RoomListItem } from "../types";

export function RoomsTable() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  /* The inactive rooms: the office, or Read on Rooms. Changing rooms: staff
     other than a teacher, or Write on Rooms for a written role. */
  const isSchoolAdmin =
    useCan("rooms", "read") ?? OFFICE_ROLES.includes(user?.role as Role);
  const canManage = useCan("rooms", "write") ?? user?.role !== ROLE.TEACHER;
  /* Deactivating and activating a room is Admin on Rooms for a written role. */
  const canRemove = useCan("rooms", "admin") ?? user?.role !== ROLE.TEACHER;

  const [toDeactivate, setToDeactivate] = useState<RoomListItem | null>(null);
  const [isDeactivating, startDeactivate] = useTransition();
  const [isActivating, startActivate] = useTransition();

  const list = usePaginatedList<RoomListItem, { view: "active" | "inactive" }>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["rooms"],
    pageSize: 20,
    /* The order the app opens this list in. */
    initialSort: { sortBy: "name", sortDir: "asc" },
    initialFilters: { view: "active" },
    fetcher: ({ page, pageSize, search, sortBy, sortDir, view }) =>
      listRoomsAction({ page, pageSize, search, sortBy, sortDir, view }),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["rooms"] });
  const isActiveView = list.filters.view === "active";

  const exportData = async (): Promise<ExportDataset> => {
    const items = await exportRoomsAction({
      search: list.searchInput || undefined,
      view: list.filters.view,
    });
    return {
      filename: "rooms",
      title: "Rooms",
      headers: [
        "Sr No.",
        "Room Name",
        "Room Type",
        "Age Range",
        "Assigned Students",
        "Capacity",
      ],
      rows: items.map((r, i) => [
        i + 1,
        r.name,
        r.room_type_label,
        r.age_range,
        r.assigned_students,
        r.capacity,
      ]),
    };
  };

  const onConfirmDeactivate = () => {
    if (!toDeactivate) return;
    startDeactivate(async () => {
      const result = await deactivateRoomAction(toDeactivate.id);
      if (result.ok) {
        toast.success(`${toDeactivate.name ?? "Room"} deactivated.`);
        await invalidate();
      } else {
        toast.error(result.error);
      }
      setToDeactivate(null);
    });
  };

  const onActivate = (room: RoomListItem) =>
    startActivate(async () => {
      const result = await activateRoomAction(room.id);
      if (result.ok) {
        toast.success(`${room.name ?? "Room"} activated.`);
        await invalidate();
      } else {
        toast.error(result.error);
      }
    });

  const [confirmDeactivate] = useOnce(onConfirmDeactivate);
  const [activate] = useOnce(onActivate);

  const columns: DataColumn<RoomListItem>[] = [
    {
      id: "name",
      header: "Room Name",
      sortable: true,
      cell: (r) => (
        <Link
          href={ROUTES.schoolAdmin.roomDetail(r.id)}
          className="font-medium hover:underline"
        >
          {r.name ?? "-"}
        </Link>
      ),
    },
    {
      id: "type",
      header: "Room Type",
      sortable: true,
      sortKey: "room_type",
      cell: (r) => r.room_type_label,
    },
    { id: "age", header: "Age Range", cell: (r) => r.age_range ?? "-" },
    {
      id: "students",
      header: "Assigned Students",
      cell: (r) => (r.assigned_students > 0 ? r.assigned_students : "-"),
    },
    {
      id: "capacity",
      header: "Capacity",
      sortable: true,
      cell: (r) => r.capacity ?? "-",
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (r) => (
        <div className="flex items-center justify-end gap-1">
          {isActiveView ? (
            <>
              <Button
                variant="soft-info"
                size="icon"
                className="size-8 rounded-chip"
                title="View"
                render={<Link href={ROUTES.schoolAdmin.roomDetail(r.id)} />}
              >
                <Eye className="size-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="size-8"
                title="History"
                render={<Link href={ROUTES.schoolAdmin.roomHistoryFor(r.id)} />}
              >
                <History className="size-4" />
              </Button>
              {canManage ? (
                <>
                  <Button
                    variant="soft-success"
                    size="icon"
                    className="size-8 rounded-chip"
                    title="Edit"
                    render={<Link href={ROUTES.schoolAdmin.roomEdit(r.id)} />}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  {canRemove ? (
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => setToDeactivate(r)}
                    >
                      Deactivate
                    </Button>
                  ) : null}
                </>
              ) : null}
            </>
          ) : canRemove ? (
            <Button
              size="sm"
              className="bg-success text-white hover:bg-success/90"
              disabled={isActivating}
              onClick={() => activate(r)}
            >
              Activate
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  /* The two lists, at the left of the toolbar with the search — the same row
     the shifts and the attendance tabs sit on. */
  const tabs = (
    <div className="flex flex-wrap items-center gap-1.5">
      {(
        [
          ["active", "Active Rooms"],
          ["inactive", "Inactive Rooms"],
        ] as const
      )
        .filter(([view]) => view === "active" || isSchoolAdmin)
        .map(([view, label]) => (
          <button
            key={view}
            type="button"
            onClick={() => list.setFilter("view", view)}
            aria-current={list.filters.view === view ? "page" : undefined}
            className={cn(
              "rounded-control border px-3.5 py-1.5 text-sm font-semibold transition-colors",
              list.filters.view === view
                ? "border-warning-soft bg-warning-soft text-warning-foreground"
                : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <ServerDataTable
        leading={tabs}
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No rooms found."
        sort={list.sort}
        onToggleSort={list.toggleSort}
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search rooms…"
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
        exportData={exportData}
        headerActions={
          <>
            <Button
              variant="outline"
              render={<Link href={ROUTES.schoolAdmin.roomHistory} />}
            >
              <History className="size-4" /> History
            </Button>
            {canRemove ? (
              <Button render={<Link href={ROUTES.schoolAdmin.roomNew} />}>
                <Plus className="size-4" /> Add Room
              </Button>
            ) : null}
          </>
        }
      />

      <Dialog
        open={toDeactivate !== null}
        onOpenChange={(open) => !open && setToDeactivate(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deactivate room?</DialogTitle>
            <DialogDescription>
              <strong>{toDeactivate?.name ?? "This room"}</strong> stops being
              offered when a child or a staff member is placed, and everyone in
              it is moved out. You can switch it back on from Inactive Rooms.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button
              variant="destructive"
              onClick={confirmDeactivate}
              disabled={isDeactivating}
            >
              {isDeactivating ? "Deactivating…" : "Deactivate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
