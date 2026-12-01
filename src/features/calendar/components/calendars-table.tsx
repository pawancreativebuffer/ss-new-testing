"use client";

/**
 * School calendars list (legacy `CalendarController::index`): title · session · events ·
 * status · modified. School Admins can activate/deactivate (one active at a time), edit, and
 * delete.
 */
import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { OFFICE_ROLES, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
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
import { Switch } from "@/components/ui/switch";
import {
  ServerDataTable,
  useOnce,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import {
  deleteCalendarAction,
  listCalendarsAction,
  setCalendarStatusAction,
} from "../actions";
import type { CalendarListItem } from "../types";

export function CalendarsTable() {
  const { user } = useAuth();
  // Legacy `CalendarController::index`: only School Admins can edit/delete/activate calendars
  // or add calendars/custom events; teachers get a read-only, active-only view.
  /* Adding and changing events: the office, or Write on the School calendar. */
  const isSchoolAdmin =
    useCan("calendar", "write") ?? OFFICE_ROLES.includes(user?.role as Role);
  /* Activating, deactivating and deleting a calendar is Admin on School
     calendar for a written role. */
  const canDelete =
    useCan("calendar", "admin") ?? OFFICE_ROLES.includes(user?.role as Role);
  const queryClient = useQueryClient();
  const [toDelete, setToDelete] = useState<CalendarListItem | null>(null);

  const list = usePaginatedList<CalendarListItem, Record<string, never>>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["calendars"],
    pageSize: 20,
    /* The order the app opens this list in. */
    initialSort: { sortBy: "id", sortDir: "desc" },
    initialFilters: {},
    fetcher: ({ page, pageSize, search, sortBy, sortDir }) =>
      listCalendarsAction({ page, pageSize, search, sortBy, sortDir }),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["calendars"] });

  /* Only one calendar can be active at a time, so the switches go quiet
     together until the school's answer comes back. */
  const [onToggleStatus, isToggling] = useOnce(
    async (cal: CalendarListItem) => {
      const res = await setCalendarStatusAction({
        id: cal.id,
        status: cal.status === 1 ? 0 : 1,
      });
      if (res.ok) await invalidate();
      else toast.error(res.error);
    },
  );

  const [onConfirmDelete, isDeleting] = useOnce(async () => {
    if (!toDelete) return;
    const res = await deleteCalendarAction(toDelete.id);
    if (!res.ok) {
      /* The calendar is still on the list, so the question still stands. */
      toast.error(res.error);
      return;
    }
    toast.success("Calendar deleted.");
    setToDelete(null);
    await invalidate();
  });

  const columns: DataColumn<CalendarListItem>[] = [
    {
      id: "title",
      header: "Title",
      cell: (c) => (
        <Link
          href={ROUTES.schoolAdmin.calendarDetail(c.id)}
          className="font-medium hover:underline"
        >
          {c.title ?? "Untitled"}
        </Link>
      ),
    },
    { id: "session", header: "Session", cell: (c) => c.session ?? "-" },
    { id: "events", header: "Events", cell: (c) => c.event_count },
    {
      id: "modified",
      header: "Modified",
      sortable: true,
      cell: (c) => c.last_modified ?? "-",
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      cell: (c) =>
        c.status === 1 ? (
          <Badge variant="success">Active</Badge>
        ) : (
          <Badge variant="neutral">Inactive</Badge>
        ),
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (c) => (
        <div className="flex items-center justify-end gap-2">
          {canDelete ? (
            <Switch
              checked={c.status === 1}
              onCheckedChange={() => onToggleStatus(c)}
              disabled={isToggling}
              aria-label="Toggle active"
            />
          ) : null}
          <Button
            variant="soft-info"
            size="icon"
            className="size-8 rounded-chip"
            title="View"
            render={<Link href={ROUTES.schoolAdmin.calendarDetail(c.id)} />}
          >
            <Eye className="size-4" />
          </Button>
          {isSchoolAdmin ? (
            <>
              <Button
                variant="soft-success"
                size="icon"
                className="size-8 rounded-chip"
                title="Edit"
                render={<Link href={ROUTES.schoolAdmin.calendarEdit(c.id)} />}
              >
                <Pencil className="size-4" />
              </Button>
              {canDelete ? (
                <Button
                  variant="soft-danger"
                  size="icon"
                  className="size-8 rounded-chip"
                  title="Delete"
                  onClick={() => setToDelete(c)}
                >
                  <Trash2 className="size-4" />
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(c) => c.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No calendars found."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search calendars…"
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
        sort={list.sort}
        onToggleSort={list.toggleSort}
        headerActions={
          /* Custom Events is a tab of this section, up beside the page's own
             title — offering it again here says the same thing twice. */
          isSchoolAdmin ? (
            <Button render={<Link href={ROUTES.schoolAdmin.calendarNew} />}>
              <Plus className="size-4" /> Add Calendar
            </Button>
          ) : undefined
        }
      />

      <Dialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete calendar?</DialogTitle>
            <DialogDescription>
              <strong>{toDelete?.title ?? "This calendar"}</strong> comes off
              the list, with the days marked on it. The school keeps a record of
              it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button
              variant="destructive"
              onClick={onConfirmDelete}
              disabled={isDeleting}
            >
              {isDeleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
