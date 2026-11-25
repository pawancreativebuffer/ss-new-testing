"use client";

/**
 * Goal (Task) create/edit form — mirrors the legacy add/edit goal modal (CLAUDE.md §4):
 * Goal Name, Type (skill) select, and a kid multi-select with "Select all" (legacy `all`).
 */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormSelect } from "@/shared/ui";
import { useCloseAfterSave } from "@/shared/ui/route-drawer";

import { createTaskAction, updateTaskAction } from "../actions";
import type { Option, TaskDetail } from "../types";

export function TaskForm({
  mode,
  taskId,
  initial = null,
  skillOptions,
  kidOptions,
  embedded = false,
  onSuccess,
  onCancel,
}: {
  mode: "create" | "edit";
  taskId?: number;
  initial?: TaskDetail | null;
  skillOptions: Option[];
  kidOptions: Option[];
  /** When rendered inside a dialog: suppress page navigation and use the callbacks below. */
  embedded?: boolean;
  onSuccess?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const closeAfterSave = useCloseAfterSave();
  const queryClient = useQueryClient();
  const [isPending, startTransition] = useTransition();

  const [taskName, setTaskName] = useState(initial?.task_name ?? "");
  const [skillId, setSkillId] = useState(
    initial?.skill_id != null ? String(initial.skill_id) : "",
  );
  const [selected, setSelected] = useState<Set<number>>(
    new Set(initial?.kid_ids ?? []),
  );
  const [kidSearch, setKidSearch] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [skillError, setSkillError] = useState<string | null>(null);

  const skillSelectOptions = useMemo(
    () => skillOptions.map((o) => ({ value: String(o.value), label: o.label })),
    [skillOptions],
  );

  const filteredKids = useMemo(() => {
    const q = kidSearch.trim().toLowerCase();
    return q
      ? kidOptions.filter((k) => k.label.toLowerCase().includes(q))
      : kidOptions;
  }, [kidOptions, kidSearch]);

  const allSelected =
    kidOptions.length > 0 && selected.size === kidOptions.length;

  const toggleKid = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected(
      allSelected ? new Set() : new Set(kidOptions.map((k) => k.value)),
    );

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextNameError = !taskName.trim() ? "Goal name is required" : null;
    const nextSkillError = !skillId ? "Type is required" : null;
    setNameError(nextNameError);
    setSkillError(nextSkillError);
    if (nextNameError || nextSkillError) return;

    const payload = {
      task_name: taskName,
      skill_id: Number(skillId),
      kids: [...selected],
    };

    startTransition(async () => {
      const res =
        mode === "create"
          ? await createTaskAction(payload)
          : await updateTaskAction(taskId as number, payload);
      if (res.ok) {
        toast.success(mode === "create" ? "Goal created." : "Goal updated.");
        /* Fire and forget: awaiting every query in the cache holds the
           panel open until the slowest of them answers. */
        void queryClient.invalidateQueries();
        if (embedded) {
          onSuccess?.();
        } else {
          closeAfterSave(ROUTES.schoolAdmin.goals);
        }
      } else {
        toast.error(res.error);
      }
    });
  };

  return (
    <form
      onSubmit={onSubmit}
      className={embedded ? "space-y-6" : "max-w-2xl space-y-6"}
    >
      <section className="space-y-4 rounded-card border bg-card p-4 shadow-card">
        <div className="space-y-1.5">
          <Label htmlFor="task_name">
            Goal Name <span className="text-destructive">*</span>
          </Label>
          <Input
            id="task_name"
            value={taskName}
            onChange={(e) => setTaskName(e.target.value)}
            aria-invalid={!!nameError}
          />
          {nameError ? (
            <p className="text-xs text-destructive">{nameError}</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="skill_id">
            Type <span className="text-destructive">*</span>
          </Label>
          <FormSelect
            id="skill_id"
            value={skillId}
            onChange={setSkillId}
            options={skillSelectOptions}
            placeholder="Select a type"
          />
          {skillError ? (
            <p className="text-xs text-destructive">{skillError}</p>
          ) : null}
        </div>
      </section>

      <section className="space-y-3 rounded-card border bg-card p-4 shadow-card">
        <div className="flex items-center justify-between">
          <Label>Assign Students ({selected.size})</Label>
          <Button type="button" variant="outline" size="sm" onClick={toggleAll}>
            {allSelected ? "Clear all" : "Select all"}
          </Button>
        </div>
        <div className="relative">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={kidSearch}
            onChange={(e) => setKidSearch(e.target.value)}
            placeholder="Search students…"
            className="pl-8"
          />
        </div>
        <div className="max-h-64 space-y-1 overflow-y-auto rounded-md border p-2">
          {filteredKids.length === 0 ? (
            <p className="p-2 text-sm text-muted-foreground">No students.</p>
          ) : (
            filteredKids.map((k) => (
              <label
                key={k.value}
                className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted/50"
              >
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={selected.has(k.value)}
                  onChange={() => toggleKid(k.value)}
                />
                {k.label}
              </label>
            ))
          )}
        </div>
      </section>

      <div className="flex items-center justify-end gap-2 border-t pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => (embedded ? onCancel?.() : router.back())}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          {mode === "create" ? "Add Goal" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
