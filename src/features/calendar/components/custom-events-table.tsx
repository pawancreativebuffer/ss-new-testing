"use client";

/**
 * Custom calendar events (the legend) — mirrors the legacy `CustomCalendarEventController` index
 * (CLAUDE.md §6) on the shared ServerDataTable with Active / Inactive tabs. Columns: Sr No. ·
 * Label · Color (swatch) · Action. Active rows: Edit · Deactivate. Inactive rows: Activate.
 * Add/Edit is a modal with Label + Color (the `type` slug is derived from the label server-side).
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ServerDataTable,
  useOnce,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  createCustomEventAction,
  deleteCustomEventAction,
  listCustomEventsPageAction,
  restoreCustomEventAction,
  updateCustomEventAction,
} from "../actions";
import type { CustomEventItem } from "../types";

export function CustomEventsTable() {
  /* Adding, changing and retiring events is Write on Custom events for a
     written role; the office keeps every button. */
  const canWrite = useCan("custom_events", "write") ?? true;
  /* Deactivating and restoring an event is Admin for a written role. */
  const canRemove = useCan("custom_events", "admin") ?? true;
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<CustomEventItem | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [label, setLabel] = useState("");
  const [color, setColor] = useState("#dc3545");
  const [confirm, setConfirm] = useState<{
    event: CustomEventItem;
    action: "activate" | "deactivate";
  } | null>(null);

  const list = usePaginatedList<
    CustomEventItem,
    { view: "active" | "inactive" }
  >({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["custom-events"],
    pageSize: 20,
    /* The order the app opens this list in. */
    initialSort: { sortBy: "id", sortDir: "desc" },
    initialFilters: { view: "active" },
    fetcher: ({ page, pageSize, search, sortBy, sortDir, view }) =>
      listCustomEventsPageAction({
        page,
        pageSize,
        search,
        sortBy,
        sortDir,
        view,
      }),
  });

  const isActiveView = list.filters.view === "active";
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["custom-events"] });

  const openCreate = () => {
    setEditing(null);
    setLabel("");
    setColor("#dc3545");
    setShowForm(true);
  };
  const openEdit = (e: CustomEventItem) => {
    setEditing(e);
    setLabel(e.label);
    setColor(e.color);
    setShowForm(true);
  };

  const [submit, isPending] = useOnce(async () => {
    const payload = { label, color };
    const res = editing
      ? await updateCustomEventAction({ ...payload, id: editing.id })
      : await createCustomEventAction(payload);
    if (res.ok) {
      toast.success(
        editing
          ? "Custom calendar event updated."
          : "Custom calendar event added.",
      );
      setShowForm(false);
      await invalidate();
    } else {
      toast.error(res.error);
    }
  });

  const [onConfirm, isConfirming] = useOnce(async () => {
    if (!confirm) return;
    const { event, action } = confirm;
    const res =
      action === "activate"
        ? await restoreCustomEventAction(event.id)
        : await deleteCustomEventAction(event.id);
    if (!res.ok) {
      /* The event is still in the list it was in, so the question still
         stands. */
      toast.error(res.error);
      return;
    }
    toast.success(
      action === "activate"
        ? "Custom calendar event activated."
        : "Custom calendar event deactivated.",
    );
    setConfirm(null);
    await invalidate();
  });

  const columns: DataColumn<CustomEventItem>[] = [
    {
      id: "label",
      header: "Label",
      sortable: true,
      cell: (e) => e.label || "-",
    },
    {
      id: "color",
      header: "Color",
      cell: (e) =>
        e.color ? (
          <span
            className="inline-block h-5 w-8 rounded border"
            style={{ backgroundColor: e.color }}
            title={e.color}
          />
        ) : (
          "-"
        ),
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (e) =>
        !canWrite ? null : isActiveView ? (
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="soft-success"
              size="icon"
              className="size-8 rounded-chip"
              title="Edit"
              onClick={() => openEdit(e)}
            >
              <Pencil className="size-4" />
            </Button>
            {canRemove ? (
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setConfirm({ event: e, action: "deactivate" })}
              >
                Deactivate
              </Button>
            ) : null}
          </div>
        ) : canRemove ? (
          <div className="flex items-center justify-end">
            <Button
              size="sm"
              className="bg-success text-white hover:bg-success/90"
              onClick={() => setConfirm({ event: e, action: "activate" })}
            >
              Activate
            </Button>
          </div>
        ) : null,
    },
  ];

  /* The two lists, at the left of the toolbar with the search. */
  const tabs = (
    <div className="flex flex-wrap items-center gap-1.5">
      {(
        [
          ["active", "Active"],
          ["inactive", "Inactive"],
        ] as const
      ).map(([view, label]) => (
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
        headerActions={
          canWrite ? (
            <Button onClick={openCreate}>
              <Plus className="size-4" /> Add custom calendar event
            </Button>
          ) : undefined
        }
        columns={columns}
        rows={list.rows}
        rowKey={(e) => e.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No custom calendar events found."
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

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing
                ? "Edit Custom Calendar Event"
                : "Add Custom Calendar Event"}
            </DialogTitle>
            <DialogDescription>
              A reusable legend entry for tagging calendar days.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ce-label">
                Custom Event Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="ce-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ce-color">
                Color <span className="text-destructive">*</span>
              </Label>
              <Input
                id="ce-color"
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-9 w-full"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowForm(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={submit}
              disabled={isPending || !label.trim()}
            >
              {isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : null}
              Submit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirm?.action === "activate"
                ? "Restore custom calendar event?"
                : "Deactivate custom calendar event?"}
            </DialogTitle>
            <DialogDescription>
              {confirm?.action === "activate"
                ? "The event can be marked on a calendar again."
                : "The event stops being offered when a day is marked. Days already marked with it keep it."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirm(null)}
              disabled={isConfirming}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={
                confirm?.action === "activate" ? "default" : "destructive"
              }
              onClick={onConfirm}
              disabled={isConfirming}
            >
              {confirm?.action === "activate" ? "Restore" : "Deactivate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
