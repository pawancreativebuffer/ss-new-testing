"use client";

/**
 * Who was moved in or out of a room, and by whom.
 *
 * The same list the app shows: one card a move, the child's name at the top
 * with whether they are still in that room, and under it when they were put
 * there and when they left — each with the person who did it. It was a
 * seven-column table before, which in a panel meant reading four of them
 * through a horizontal scrollbar.
 */
import { ArrowRightLeft, LogIn, LogOut, Search } from "lucide-react";

import { formatDateTime, getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FilterField,
  FilterMenu,
  FormSelect,
  usePaginatedList,
} from "@/shared/ui";
import type { SelectOption } from "@/types";

import { listRoomHistoryAction } from "../actions";
import type { RoomHistoryRow } from "../types";

const PAGE_SIZE = 25;

/** One moment in a child's time in a room. */
function Moment({
  icon,
  label,
  date,
  by,
}: {
  icon: React.ReactNode;
  label: string;
  date: string | null;
  by: string | null;
}) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      {icon}
      <span>
        {label}{" "}
        <span className="font-bold text-foreground">
          {date ? formatDateTime(date) : "—"}
        </span>
        {by ? ` by ${by}` : ""}
      </span>
    </div>
  );
}

function HistoryCard({
  row,
  showRoom,
}: {
  row: RoomHistoryRow;
  showRoom: boolean;
}) {
  /* No removal date means the child is still in that room. */
  const current = !row.removed_on;

  return (
    <li className="rounded-card-sm border border-border p-3.5">
      <div className="flex items-center gap-3">
        <Avatar className="size-10">
          <AvatarFallback className="text-[14px]">
            {getInitials(row.student_name)}
          </AvatarFallback>
        </Avatar>

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">
            {row.student_name ?? "Student"}
          </p>
          {showRoom ? (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {row.room_name ?? "Room since deleted"}
            </p>
          ) : null}
        </div>

        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-chip px-2.5 py-1 text-[12px] font-bold",
            current
              ? "bg-success-soft text-success-foreground"
              : "bg-muted text-muted-foreground",
          )}
        >
          {current ? (
            <LogIn className="size-3" />
          ) : (
            <ArrowRightLeft className="size-3" />
          )}
          {current ? "In room" : "Moved out"}
        </span>
      </div>

      <div className="mt-3 space-y-2 border-t border-border pt-3">
        <Moment
          icon={<LogIn className="size-3.5" />}
          label="Assigned"
          date={row.assigned_on}
          by={row.assigned_by}
        />
        {row.removed_on ? (
          <Moment
            icon={<LogOut className="size-3.5" />}
            label="Removed"
            date={row.removed_on}
            by={row.removed_by}
          />
        ) : null}
      </div>
    </li>
  );
}

export function RoomHistoryTable({
  rooms,
  initialRoom,
}: {
  rooms: SelectOption[];
  initialRoom?: number;
}) {
  /*
   * One room's history stays on that room.
   *
   * Opened from a room — its row's action, or its detail panel — the Room
   * picker is not offered at all. It let a person step into another room's log
   * from inside the one they had asked for, with nothing on the page to say
   * they had moved; the app draws this the same way, and keeps the picker for
   * the standalone list that starts on every room.
   */
  const oneRoom = initialRoom != null;
  const roomOptions: SelectOption[] = [
    { value: "all", label: "All Rooms" },
    ...rooms,
  ];

  const list = usePaginatedList<RoomHistoryRow, { room: string }>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["room-history"],
    /* The order the app opens this list in. */
    initialSort: { sortBy: "id", sortDir: "desc" },
    pageSize: PAGE_SIZE,
    initialFilters: { room: initialRoom ? String(initialRoom) : "all" },
    fetcher: ({ page, pageSize, search, sortBy, sortDir, room }) =>
      listRoomHistoryAction({
        page,
        pageSize,
        search,
        sortBy,
        sortDir,
        room: !room || room === "all" ? undefined : Number(room),
      }),
  });

  /* One room's history names the child, not the room it is already about. */
  const showRoom = !list.filters.room || list.filters.room === "all";

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 [&_button]:h-10 [&_input]:h-10">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={list.searchInput}
            onChange={(e) => list.setSearchInput(e.target.value)}
            placeholder={
              oneRoom ? "Search by student…" : "Search by room or student…"
            }
            className="pl-9"
          />
        </div>
        {oneRoom ? null : (
          <FilterMenu
            values={list.filters}
            defaults={{ room: "all" }}
            onApply={list.applyFilters}
          >
            {(draft, set) => (
              <FilterField label="Room">
                <FormSelect
                  value={draft.room}
                  onChange={(v) => set("room", v)}
                  options={roomOptions}
                  placeholder="Select Room"
                  className="w-full"
                />
              </FilterField>
            )}
          </FilterMenu>
        )}
      </div>

      {list.rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {list.isFetching ? "Loading…" : "No history found."}
        </p>
      ) : (
        <ul className="space-y-2.5">
          {list.rows.map((row) => (
            <HistoryCard key={row.id} row={row} showRoom={showRoom} />
          ))}
        </ul>
      )}

      {list.totalPages > 1 ? (
        <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <Button
            variant="outline"
            size="sm"
            disabled={list.page <= 1 || list.isFetching}
            onClick={() => list.goToPage(Math.max(1, list.page - 1))}
          >
            Prev
          </Button>
          <span>
            Page {list.page} of {list.totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={list.page >= list.totalPages || list.isFetching}
            onClick={() => list.goToPage(list.page + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
}
