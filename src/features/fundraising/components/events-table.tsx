"use client";

/**
 * Events list (legacy `EventController@liveEvent` / `getPastEventList` DataTables).
 * - Live (`variant="live"`): Sr No · Event Name · Date · Action [Edit · View · Deactivate ·
 *   Go To Website] + an "Add Event" button.
 * - Past (`variant="past"`): Sr No · Event Name · Date · Action [View · Activate].
 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Eye, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import {
  ServerDataTable,
  useOnce,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  listLiveEventsAction,
  listPastEventsAction,
  setEventStatusAction,
} from "../actions";
import type { EventListItem } from "../types";

function formatDate(iso: string | null): string {
  if (!iso) return "N/A";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
}

export function EventsTable({ variant }: { variant: "live" | "past" }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  /* Adding and changing events is Write on Fundraising for a written role. */
  const canWrite = useCan("fundraising", "write") ?? true;
  /* Adding an event and switching one on or off is Admin for a written role. */
  const canAdmin = useCan("fundraising", "admin") ?? true;
  const isLive = variant === "live";
  const queryKey = ["fundraising-events", variant];
  const [toToggle, setToToggle] = useState<EventListItem | null>(null);

  const list = usePaginatedList<EventListItem, Record<string, never>>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey,
    pageSize: 20,
    initialFilters: {},
    fetcher: ({ page, pageSize, search, sortBy, sortDir }) =>
      (isLive ? listLiveEventsAction : listPastEventsAction)({
        page,
        pageSize,
        search,
        sortBy,
        sortDir,
      }),
  });

  // Live → deactivate (status 0); Past → activate (status 1).
  const [onConfirmToggle, isToggling] = useOnce(async () => {
    if (!toToggle) return;
    const nextStatus = isLive ? 0 : 1;
    const res = await setEventStatusAction(toToggle.id, nextStatus);
    if (!res.ok) {
      /* The event has not moved, so the question still stands. */
      toast.error(res.error);
      return;
    }
    toast.success(isLive ? "Event deactivated." : "Event activated.");
    setToToggle(null);
    await queryClient.invalidateQueries({ queryKey });
  });

  const columns: DataColumn<EventListItem>[] = [
    {
      id: "name",
      header: "Event Name",
      sortable: true,
      cell: (r) => <span className="font-medium">{r.name ?? "—"}</span>,
    },
    {
      id: "date",
      header: "Date",
      sortable: true,
      cell: (r) => formatDate(r.date),
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (r) => (
        <div className="flex items-center justify-end gap-1">
          {isLive && canWrite ? (
            <Button
              variant="soft-success"
              size="icon"
              className="size-8 rounded-chip"
              title="Edit"
              render={
                <Link
                  href={ROUTES.schoolAdmin.fundraisingEventEdit(r.slug ?? "")}
                />
              }
            >
              <Pencil className="size-4" />
            </Button>
          ) : null}
          <Button
            variant="soft-info"
            size="icon"
            className="size-8 rounded-chip"
            title="View"
            render={
              <Link
                href={ROUTES.schoolAdmin.fundraisingEventDetail(r.slug ?? "")}
              />
            }
          >
            <Eye className="size-4" />
          </Button>
          {!canAdmin ? null : isLive ? (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setToToggle(r)}
            >
              Deactivate
            </Button>
          ) : (
            <Button
              size="sm"
              className="bg-success text-white hover:bg-success/90"
              onClick={() => setToToggle(r)}
            >
              Activate
            </Button>
          )}
          {isLive ? (
            <Button
              variant="outline"
              size="sm"
              title="Go To Website"
              render={
                <Link
                  href={ROUTES.public.event(r.slug ?? "")}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
            >
              <ExternalLink className="size-3" /> Go To Website
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <ServerDataTable
        /* On the toolbar with the search, like every other list's own
           action. */
        headerActions={
          isLive && canAdmin ? (
            <Button
              onClick={() =>
                router.push(ROUTES.schoolAdmin.fundraisingEventNew)
              }
            >
              <Plus className="size-4" /> Add Event
            </Button>
          ) : undefined
        }
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage={isLive ? "No live events." : "No past events."}
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search events…"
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

      <Dialog
        open={toToggle !== null}
        onOpenChange={(o) => !o && setToToggle(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {isLive ? "Deactivate event?" : "Activate event?"}
            </DialogTitle>
            <DialogDescription>
              {isLive ? (
                <>
                  <strong>{toToggle?.name}</strong> will move to Past Events and
                  stop accepting purchases.
                </>
              ) : (
                <>
                  <strong>{toToggle?.name}</strong> will move back to Live
                  Events.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button
              variant={isLive ? "destructive" : "default"}
              onClick={onConfirmToggle}
              disabled={isToggling}
            >
              {isToggling ? "Saving…" : isLive ? "Deactivate" : "Activate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
