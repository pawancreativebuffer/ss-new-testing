"use client";

/**
 * Choosing an assessment's goals — two lists side by side.
 *
 * Left, every goal the school has written, searchable; right, the ones chosen,
 * in the order they will sit on the sheet, each with a due date of its own.
 * A goal crosses over with a click (or the arrow), is put in place by dragging
 * or the up/down buttons, and goes back with ←. Nothing changes on the form
 * until "Use these goals" — Cancel leaves it as it was.
 */
import { useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  GripVertical,
  Search,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export interface PickableGoal {
  id: number;
  name: string;
  item_count: number;
}

export function GoalPickerDialog({
  open,
  onOpenChange,
  goals,
  chosen,
  dues,
  defaultDue,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  goals: PickableGoal[];
  chosen: number[];
  dues: Record<number, string>;
  /** What a goal with no date of its own is due — shown as a hint. */
  defaultDue: string | null;
  onDone: (chosen: number[], dues: Record<number, string>) => void;
}) {
  const [picked, setPicked] = useState<number[]>(chosen);
  const [dates, setDates] = useState<Record<number, string>>(dues);
  const [search, setSearch] = useState("");
  const [dragging, setDragging] = useState<number | null>(null);

  /* Mounted only while open, so each opening starts from what the form
     holds now. */

  const byId = new Map(goals.map((goal) => [goal.id, goal]));
  const term = search.trim().toLowerCase();
  const available = goals.filter(
    (goal) =>
      !picked.includes(goal.id) && goal.name.toLowerCase().includes(term),
  );

  const add = (id: number) => setPicked((current) => [...current, id]);
  const remove = (id: number) =>
    setPicked((current) => current.filter((value) => value !== id));
  const move = (from: number, to: number) =>
    setPicked((current) => {
      if (to < 0 || to >= current.length || from === to) return current;
      const next = [...current];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item!);
      return next;
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="z-[60] sm:max-w-[960px]"
        overlayClassName="z-[60]"
      >
        <DialogHeader>
          <DialogTitle>Choose goals</DialogTitle>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 md:grid-cols-2">
          {/* Every goal not yet chosen. */}
          <section className="flex min-h-0 flex-col rounded-lg border">
            <div className="flex items-center justify-between gap-2 border-b p-3">
              <p className="text-sm font-semibold">All goals</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={available.length === 0}
                onClick={() =>
                  setPicked((current) => [
                    ...current,
                    ...available.map((goal) => goal.id),
                  ])
                }
              >
                Add all shown
              </Button>
            </div>
            <div className="relative border-b p-2">
              <Search className="pointer-events-none absolute top-1/2 left-4.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search goals"
                className="pl-8"
              />
            </div>
            <ul className="h-80 overflow-y-auto p-1">
              {available.length === 0 ? (
                <li className="px-2 py-6 text-center text-sm text-muted-foreground">
                  {goals.length === picked.length
                    ? "Every goal is chosen."
                    : "No goal matches."}
                </li>
              ) : (
                available.map((goal) => (
                  <li key={goal.id}>
                    <button
                      type="button"
                      onClick={() => add(goal.id)}
                      className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-muted"
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {goal.name}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {goal.item_count}{" "}
                        {goal.item_count === 1 ? "item" : "items"}
                      </span>
                      <ArrowRight className="size-4 text-muted-foreground" />
                    </button>
                  </li>
                ))
              )}
            </ul>
          </section>

          {/* The chosen ones, in sheet order, each with its own due date. */}
          <section className="flex min-h-0 flex-col rounded-lg border">
            <div className="flex items-center justify-between gap-2 border-b p-3">
              <p className="text-sm font-semibold">
                On this assessment{" "}
                <span className="font-normal text-muted-foreground">
                  ({picked.length})
                </span>
              </p>
              {picked.length > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setPicked([])}
                >
                  Clear
                </Button>
              ) : null}
            </div>
            <ol className="h-80 space-y-1 overflow-y-auto p-1">
              {picked.length === 0 ? (
                <li className="px-2 py-6 text-center text-sm text-muted-foreground">
                  Click a goal on the left to add it here.
                </li>
              ) : (
                picked.map((id, index) => (
                  <li
                    key={id}
                    draggable
                    onDragStart={() => setDragging(index)}
                    onDragEnd={() => setDragging(null)}
                    onDragOver={(event) => {
                      event.preventDefault();
                      if (dragging !== null && dragging !== index) {
                        move(dragging, index);
                        setDragging(index);
                      }
                    }}
                    className={cn(
                      "rounded-md border bg-background p-2",
                      dragging === index && "opacity-50",
                    )}
                  >
                    <div className="flex items-center gap-1.5">
                      <GripVertical
                        className="size-4 shrink-0 cursor-grab text-muted-foreground"
                        aria-hidden
                      />
                      <span className="w-5 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">
                        {byId.get(id)?.name ?? "Goal"}
                      </span>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7"
                        aria-label="Move up"
                        disabled={index === 0}
                        onClick={() => move(index, index - 1)}
                      >
                        <ArrowUp className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7"
                        aria-label="Move down"
                        disabled={index === picked.length - 1}
                        onClick={() => move(index, index + 1)}
                      >
                        <ArrowDown className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7"
                        aria-label="Take off"
                        onClick={() => remove(id)}
                      >
                        <ArrowLeft className="size-4" />
                      </Button>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 pl-11">
                      <label
                        className="text-xs text-muted-foreground"
                        htmlFor={`goal-due-${id}`}
                      >
                        Due
                      </label>
                      <Input
                        id={`goal-due-${id}`}
                        type="date"
                        className="h-8 w-40 text-xs"
                        value={dates[id] ?? ""}
                        onChange={(event) =>
                          setDates((current) => ({
                            ...current,
                            [id]: event.target.value,
                          }))
                        }
                      />
                      {!dates[id] && defaultDue ? (
                        <span className="text-xs text-muted-foreground">
                          {defaultDue}
                        </span>
                      ) : null}
                    </div>
                  </li>
                ))
              )}
            </ol>
            <p className="border-t p-2 text-xs text-muted-foreground">
              Drag or use the arrows to set the order on the sheet. IXL is added
              last on its own.
            </p>
          </section>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => {
              /* Only the dates of goals still chosen go back. */
              onDone(
                picked,
                Object.fromEntries(
                  Object.entries(dates).filter(
                    ([id, value]) => value && picked.includes(Number(id)),
                  ),
                ),
              );
              onOpenChange(false);
            }}
          >
            Use {picked.length} goal{picked.length === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
