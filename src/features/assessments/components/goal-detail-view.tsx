"use client";

/**
 * Goal (Task) detail — the legacy "Goal Details" screen (`tasks/show.blade.php`). A header
 * card (Goal Name · Type Associated · Created On · Created By) over a **Students Data (N)**
 * section: a searchable, checkbox-selectable table of the goal's students (Sr No. · Student
 * Name · Assessment Trail · Assessment Final Score · Action). The section toolbar has
 * **Update Remark** (records trials for the selected students) and **View Chart**; each row's
 * eye action opens a read-only **Show Remark** view.
 */
import { useMemo, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Eye, Plus, Search } from "lucide-react";

import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { goalDetailRowsAction } from "../actions";
import type { AssessmentRow, TaskDetail } from "../types";
import type { RemarkKid } from "./remark-editor-dialog";

// Lazy-loaded modals: each ships in its own client chunk, fetched on demand.
const RemarkEditorDialog = dynamic(() =>
  import("./remark-editor-dialog").then((m) => m.RemarkEditorDialog),
);
const ShowRemarkDialog = dynamic(() =>
  import("./show-remark-dialog").then((m) => m.ShowRemarkDialog),
);
const ChartDialog = dynamic(() =>
  import("./chart-dialog").then((m) => m.ChartDialog),
);

/** One fact: the name on the left, the answer on the right. */
function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-border py-3 first:border-t-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-right text-[14px] font-semibold">
        {value || <span className="text-border">—</span>}
      </dd>
    </div>
  );
}

export function GoalDetailView({ task }: { task: TaskDetail }) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<RemarkKid[] | null>(null);
  const [viewing, setViewing] = useState<AssessmentRow | null>(null);
  const [chartOpen, setChartOpen] = useState(false);

  const { data: rows = [], refetch } = useQuery({
    queryKey: ["goal-detail", task.id],
    queryFn: () => goalDetailRowsAction(task.id),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => (r.kid_name ?? "").toLowerCase().includes(q));
  }, [rows, search]);

  const toggle = (kidId: number, checked: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(kidId);
      else next.delete(kidId);
      return next;
    });

  const openUpdateRemark = () => {
    const kids: RemarkKid[] = rows
      .filter((r) => selected.has(r.kid_id))
      .map((r) => ({
        kidId: r.kid_id,
        name: r.kid_name ?? "Student",
        kidAssessmentId: r.kidAssessment_id,
      }));
    if (kids.length === 0) return;
    setEditing(kids);
  };

  /* 0–100 for the bar; the score comes back as "40%" or as nothing at all. */
  const scoreValue = (score: string | null | undefined) => {
    const n = Number.parseInt(score ?? "", 10);
    return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0;
  };

  return (
    <div className="space-y-4">
      <dl className="rounded-control border border-border px-4">
        <Fact label="Goal" value={task.task_name} />
        <Fact label="Type associated" value={task.skill_name} />
        <Fact
          label="Created on"
          value={task.created_at ? formatDate(task.created_at) : null}
        />
        <Fact label="Created by" value={task.created_by_name} />
      </dl>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold">
            Students Data ({task.total_students})
          </h3>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setChartOpen(true)}
          >
            <BarChart3 className="size-4" /> Chart
          </Button>
        </div>

        <div className="relative">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search students…"
            className="pl-9"
          />
        </div>

        {/* Recording a remark for several children at once is what the select
            is for, so the button only appears once somebody is chosen. */}
        {selected.size > 0 ? (
          <Button className="w-full" onClick={openUpdateRemark}>
            <Plus className="size-4" /> Update remark · {selected.size}
          </Button>
        ) : null}

        {filtered.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No students assigned.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {filtered.map((r) => {
              const started = r.kidAssessment_id != null;
              const value = scoreValue(r.score);
              return (
                <li
                  key={r.kid_id}
                  className="rounded-control border border-border px-3.5 py-3"
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      className="size-4 shrink-0 accent-primary"
                      checked={selected.has(r.kid_id)}
                      onChange={(e) => toggle(r.kid_id, e.target.checked)}
                      aria-label={`Select ${r.kid_name ?? "student"}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">
                        {r.kid_name ?? "Student"}
                      </p>
                      <p className="mt-0.5 text-[12px] text-muted-foreground">
                        {started
                          ? `${r.assessments_trial} ${
                              r.assessments_trial === 1 ? "trial" : "trials"
                            }`
                          : "Not started"}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "text-sm font-bold",
                        !started && "text-muted-foreground",
                      )}
                    >
                      {started ? (r.score ?? "0%") : "—"}
                    </span>
                    <Button
                      variant="soft-info"
                      size="icon"
                      className="size-8 shrink-0 rounded-chip"
                      title="View details"
                      onClick={() => setViewing(r)}
                    >
                      <Eye className="size-4" />
                    </Button>
                  </div>

                  {/* A bar rather than a number alone: down a list of children,
                      progress is something to compare at a glance. */}
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-success"
                      style={{ width: started ? `${value}%` : 0 }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {editing ? (
        <RemarkEditorDialog
          open={editing !== null}
          onOpenChange={(open) => !open && setEditing(null)}
          taskId={task.id}
          kids={editing}
          onSaved={() => {
            setEditing(null);
            setSelected(new Set());
            void refetch();
          }}
        />
      ) : null}

      {viewing ? (
        <ShowRemarkDialog
          open={viewing !== null}
          onOpenChange={(open) => !open && setViewing(null)}
          kidId={viewing.kid_id}
          kidAssessmentId={viewing.kidAssessment_id}
          title={`${viewing.kid_name ?? "Student"} — ${task.task_name ?? "Goal"}`}
        />
      ) : null}

      <ChartDialog
        open={chartOpen}
        onOpenChange={setChartOpen}
        taskId={task.id}
      />
    </div>
  );
}
