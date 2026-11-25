"use client";

/**
 * In-app notification center — the user's notifications with seen/unseen styling, a "mark all
 * read" action, and per-item mark-seen on click (legacy `FirebaseNotificationController` index).
 */
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCheck } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ServerDataTable,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import {
  listNotificationsAction,
  markAllSeenAction,
  markSeenAction,
} from "../actions";
import { notificationHref } from "../lib/notification-link";
import type { NotificationItem } from "../types";

export function NotificationsCenter() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [isPending, start] = useTransition();

  const list = usePaginatedList<NotificationItem, Record<string, never>>({
    queryKey: ["notifications"],
    /* The order the app opens this list in. */
    initialSort: { sortBy: "id", sortDir: "desc" },
    urlKey: "notifications",
    initialFilters: {},
    fetcher: ({ page, pageSize, sortBy, sortDir }) =>
      listNotificationsAction({ page, pageSize, sortBy, sortDir }),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["notifications"] });

  const onMarkAll = () =>
    start(async () => {
      const res = await markAllSeenAction();
      if (res.ok) {
        toast.success("All notifications marked as read.");
        await invalidate();
      }
    });

  /*
   * Reading a notification opens what it is about.
   *
   * Clicking a row used to do one thing — mark it read — and leave the reader
   * where they were, with the note or the photograph it announced still to be
   * found by hand. The same `route` the phone uses says where it belongs here.
   */
  const onOpen = (n: NotificationItem) => {
    const href = notificationHref(n.data);
    if (!n.seen) {
      start(async () => {
        await markSeenAction(n.id);
        await invalidate();
      });
    }
    if (href) router.push(href);
  };

  const columns: DataColumn<NotificationItem>[] = [
    {
      id: "notification",
      header: "Notification",
      sortable: true,
      cell: (n) => (
        <button
          type="button"
          className={cn(
            "block w-full text-left",
            notificationHref(n.data) ? "cursor-pointer hover:underline" : "",
          )}
          onClick={() => onOpen(n)}
        >
          <span
            className={cn("text-sm", n.seen ? "font-normal" : "font-semibold")}
          >
            {n.title ?? "Notification"}
          </span>
          {n.body ? (
            <span className="block text-xs text-muted-foreground">
              {n.body}
            </span>
          ) : null}
        </button>
      ),
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      headerClassName: "w-28",
      cell: (n) =>
        n.seen ? (
          <Badge variant="secondary">Read</Badge>
        ) : (
          <Badge className="bg-primary/15 text-primary">New</Badge>
        ),
    },
    {
      id: "created",
      header: "Received",
      sortable: true,
      headerClassName: "w-44",
      cell: (n) => n.created_at ?? "-",
    },
  ];

  return (
    <div className="space-y-4">
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(n) => n.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No notifications."
        /*
         * No search box here on purpose.
         *
         * There was one, and it did nothing: the list is paged on the server,
         * and the notifications query has no search to pass a term to — so
         * typing filtered the page in front of you not at all and quietly left
         * the reader thinking their notification did not exist. A control that
         * answers nothing is worse than none; when the server can search these
         * rows, the box comes back with it.
         */
        /* Where every list keeps what it can do — on the right of its own
           toolbar, where the search would otherwise stand rather than on a line
           of its own. */
        headerActions={
          <Button
            variant="soft-danger"
            onClick={onMarkAll}
            disabled={isPending}
          >
            <CheckCheck className="size-4" /> Mark all read
          </Button>
        }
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
    </div>
  );
}
