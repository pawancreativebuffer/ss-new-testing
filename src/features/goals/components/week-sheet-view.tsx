"use client";

/**
 * A child's week — every goal on one sheet, the school's own paper.
 *
 * One assessment after another, each goal's Monday-to-Friday grid under its
 * heading and IXL last. Clicking a day opens that whole day — every goal on
 * the sheet in one form, a row per item with its attempts side by side, so a
 * ten-goal day is filled in and saved once rather than goal by goal.
 *
 * The week can be any week — the arrows move by one, the picker jumps.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Search,
} from "lucide-react";
import { toast } from "sonner";

import { useCan } from "@/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useOnce } from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  getStudentWeekAction,
  goalOptionsAction,
  listAssessmentsAction,
  markDayStatusAction,
  saveDaysAction,
  weekRosterAction,
} from "../actions";
import type { RosterDay, WeekRoster } from "../services/week-roster.service";
import {
  GOAL_STATUS,
  INPUT_TYPE,
  type GoalDay,
  type StudentWeekSheet,
  type WeekGoalSheet,
} from "../types";

function isoOf(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The date itself on a weekday; the Monday after it on a weekend. */
function firstWeekday(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  const day = date.getDay();
  if (day === 6) date.setDate(date.getDate() + 2);
  if (day === 0) date.setDate(date.getDate() + 1);
  return isoOf(date);
}

function shiftWeeks(iso: string, weeks: number): string {
  const date = new Date(`${iso}T00:00:00`);
  date.setDate(date.getDate() + weeks * 7);
  return isoOf(date);
}

/** What a day's cell says at a glance. */
function dayLabel(day: GoalDay, goal: WeekGoalSheet): string {
  if (day.day_status_label) return day.day_status_label;
  if (day.entries.length === 0) return "";
  if (goal.items.length === 1) {
    const prompts = day.entries
      .filter((entry) => entry.prompt_code)
      .map((entry) => entry.prompt_code)
      .join(" / ");
    const number = day.entries.find(
      (entry) => entry.field_key === null && entry.number_value != null,
    );
    return prompts || (number ? `${number.number_value}%` : "");
  }
  return day.score_pct == null ? "" : `${day.score_pct}%`;
}

interface Options {
  students: { id: number; name: string }[];
  quarters: {
    id: number;
    label: string;
    start_date: string;
    end_date: string;
  }[];
  prompt_levels: {
    code: string;
    label: string;
    score: number;
    min_average: number;
  }[];
  day_statuses: { code: string; label: string }[];
}

export function WeekSheetView() {
  /* Filling in a day is Write on the weekly sheet for a written role. */
  const canWrite = useCan("goal_week", "write") ?? true;
  const [kidId, setKidId] = useState("");
  const [anchor, setAnchor] = useState(() => isoOf(new Date()));

  const [search, setSearch] = useState("");
  /** The day being filled in. */
  const [editing, setEditing] = useState<string | null>(null);

  const optionsQuery = useQuery({
    queryKey: ["goal-options"],
    queryFn: goalOptionsAction,
  });

  /* One request per child per week — the whole sheet comes back together. */
  const sheetQuery = useQuery({
    queryKey: ["goal-week", kidId, anchor],
    queryFn: () => getStudentWeekAction(Number(kidId), anchor),
    enabled: Boolean(kidId),
    /* Always asked again on opening: attendance (absent days) is changed on
       other screens and in the app, and a week read a minute ago may be out
       of date. */
    staleTime: 0,
  });

  const options: Options | null =
    optionsQuery.data && !("error" in optionsQuery.data)
      ? {
          students: optionsQuery.data.students,
          quarters: optionsQuery.data.years.flatMap((year) =>
            year.quarters.map((quarter) => ({
              id: quarter.id,
              label: `${year.name} · ${quarter.name}`,
              start_date: quarter.start_date,
              end_date: quarter.end_date,
            })),
          ),
          prompt_levels: optionsQuery.data.prompt_levels,
          day_statuses: optionsQuery.data.day_statuses,
        }
      : null;

  /*
   * Student, then quarter, then assessment — the order the school works in.
   *
   * The week shows only the chosen assessment's goals, so a day's dialog is
   * that assessment's questions and nothing else.
   */
  const [groupId, setGroupId] = useState("");

  const quarterItems = useMemo(
    () =>
      (options?.quarters ?? []).map((quarter) => ({
        value: String(quarter.id),
        label: quarter.label,
      })),
    [options?.quarters],
  );

  const groupsQuery = useQuery({
    queryKey: ["goal-groups", "for-week", kidId],
    queryFn: () =>
      listAssessmentsAction({
        kid_id: Number(kidId),
        status: GOAL_STATUS.ACTIVE,
        pageSize: 100,
      }),
    enabled: Boolean(kidId),
  });
  /*
   * The quarter is the one the chosen week falls in — never left blank.
   *
   * It was its own setting that started empty, so it read "Choose a quarter"
   * while a week was plainly showing. Now the date decides it: change the date
   * and the quarter follows; choose a quarter and the date moves into it.
   */
  const quarterId = String(
    options?.quarters.find(
      (quarter) => quarter.start_date <= anchor && anchor <= quarter.end_date,
    )?.id ?? "",
  );
  const groups =
    groupsQuery.data && !("error" in groupsQuery.data)
      ? groupsQuery.data.items.filter((group) => {
          /* Any assessment running in the quarter — one written for it,
               across several, or for the whole year. */
          const quarter = options?.quarters.find(
            (q) => String(q.id) === quarterId,
          );
          if (!quarter) return true;
          return (
            (group.start_date ?? "") <= quarter.end_date &&
            (group.due_date ?? quarter.end_date) >= quarter.start_date
          );
        })
      : [];
  /* The assessment shown: the one chosen if it is in this quarter, otherwise
     the quarter's first — so moving to another quarter opens that quarter's
     assessment instead of an empty sheet. */
  const activeGroupId = groups.some((group) => String(group.id) === groupId)
    ? groupId
    : String(groups[0]?.id ?? "");
  const groupItems = groups.map((group) => ({
    value: String(group.id),
    label: group.title,
  }));

  /* A quarter opens on today's week if today is in it, else its first week. */
  const chooseQuarter = (value: string) => {
    setGroupId("");
    const quarter = options?.quarters.find((q) => String(q.id) === value);
    const now = isoOf(new Date());
    if (!quarter) return;
    setAnchor(
      now >= quarter.start_date && now <= quarter.end_date
        ? now
        : firstWeekday(quarter.start_date),
    );
  };

  /* Every student's week, while no single student is open. */
  const rosterQuery = useQuery({
    queryKey: ["goal-roster", anchor],
    queryFn: () => weekRosterAction(anchor),
    enabled: !kidId,
    // Same reason as the week: absences are marked elsewhere.
    staleTime: 0,
  });
  /* A row opens the student's sheet; a day on it opens that day to fill in. */
  const openRow = (
    row: { kid_id: number; group_id: number | null; student_name?: string },
    date?: string,
  ) => {
    setKidId(String(row.kid_id));
    setGroupId(row.group_id ? String(row.group_id) : "");
    setSearch(row.student_name ?? "");
    if (date) setEditing(date);
  };

  const sheet: StudentWeekSheet | null =
    sheetQuery.data && !("error" in sheetQuery.data) ? sheetQuery.data : null;
  const loading = sheetQuery.isPending && Boolean(kidId);

  const load = () => sheetQuery.refetch();

  const download = async (kind: "xlsx" | "docx") => {
    if (!sheet) return;
    const url =
      kind === "docx"
        ? `/api/goals/week-export?kid_id=${sheet.kid_id}&week=${sheet.week_of}`
        : `/api/goals/export?ids=${goals
            .map((goal) => goal.student_goal_id)
            .join(",")}`;
    window.open(url, "_blank");
  };

  /* The chosen assessment's goals. */
  const goals = (sheet?.goals ?? []).filter(
    (goal) => !activeGroupId || String(goal.group_id) === activeGroupId,
  );

  return (
    <div className="space-y-4">
      {/* The white block every list is read in — the toolbar and the week
          inside it, rather than loose on the page. */}
      <div className="space-y-4 rounded-card border border-border bg-card p-4 shadow-card">
        {/* The toolbar every list carries: what you are looking for on the
            left, what you are looking at on the right. */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-end [&_[data-slot=select-trigger]]:h-10 [&_button]:h-10 [&_input]:h-10">
          <div className="flex flex-wrap items-center gap-2">
            {/* One field for both: typing narrows the list below, and the
                matches drop down to be picked. With a student open it holds
                their name, and typing over it switches to another. */}
            <StudentSearch
              students={options?.students ?? []}
              value={search}
              onChange={setSearch}
              onPick={(student) => {
                setKidId(String(student.id));
                setGroupId("");
                setSearch(student.name);
              }}
            />
            {kidId ? (
              <Button
                variant="outline"
                onClick={() => {
                  setKidId("");
                  setGroupId("");
                  setSearch("");
                }}
              >
                <ChevronLeft className="size-4" /> All students
              </Button>
            ) : null}

            <Select
              items={quarterItems}
              value={quarterId}
              onValueChange={(value) => chooseQuarter(value ?? "")}
            >
              <SelectTrigger className="w-44">
                <SelectValue placeholder="Choose a quarter" />
              </SelectTrigger>
              <SelectContent>
                {quarterItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              items={groupItems}
              value={activeGroupId}
              onValueChange={(value) => setGroupId(value ?? "")}
              disabled={!kidId}
            >
              <SelectTrigger className="w-44">
                <SelectValue placeholder="Choose an assessment" />
              </SelectTrigger>
              <SelectContent>
                {groupItems.length === 0 ? (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">
                    No assessment in this quarter.
                  </div>
                ) : (
                  groupItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>

            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon"
                onClick={() => setAnchor(shiftWeeks(anchor, -1))}
                aria-label="Previous week"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Input
                type="date"
                className="w-36"
                value={anchor}
                onChange={(event) => setAnchor(event.target.value)}
                aria-label="Week of"
              />
              <Button
                variant="outline"
                size="icon"
                onClick={() => setAnchor(shiftWeeks(anchor, 1))}
                aria-label="Next week"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>

            {sheet && goals.length > 0 ? (
              <TooltipProvider delay={100}>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label="Week as Word"
                        onClick={() => void download("docx")}
                      >
                        <FileText className="size-4" />
                      </Button>
                    }
                  />
                  <TooltipContent>Week as Word</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label="Report as Excel"
                        onClick={() => void download("xlsx")}
                      >
                        <Download className="size-4" />
                      </Button>
                    }
                  />
                  <TooltipContent>Report as Excel</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            ) : null}
          </div>
        </div>

        {!kidId ? (
          <WeekRosterTable
            query={rosterQuery}
            search={search}
            onOpen={openRow}
            statuses={options?.day_statuses ?? []}
          />
        ) : !activeGroupId ? (
          <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
            {groupsQuery.isPending
              ? "Loading assessments…"
              : `No active assessment for this student in ${
                  options?.quarters.find((q) => String(q.id) === quarterId)
                    ?.label ?? "this week's quarter"
                }. Use the arrows or the quarter to go to one that has.`}
          </div>
        ) : loading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} className="h-24 w-full" />
            ))}
          </div>
        ) : !sheet || goals.length === 0 ? (
          <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
            Nothing on this week yet.
          </div>
        ) : (
          <div className="space-y-6">
            {/* The week as the paper heads it. */}
            <p className="text-sm font-semibold">
              Week of {weekOfLabel(sheet.week_of)}
            </p>
            {goals.map((goal, index) => {
              const previous = index > 0 ? goals[index - 1] : null;
              const heading =
                goal.group_title && goal.group_title !== previous?.group_title
                  ? goal.group_title
                  : null;

              return (
                <div key={goal.student_goal_id} className="space-y-2">
                  {heading ? (
                    <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                      {heading}
                    </p>
                  ) : null}

                  <div className="rounded-lg border p-4">
                    <div className="mb-1 flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold">
                        {goal.template_name}
                      </p>
                      {goal.is_fixed ? (
                        <Badge variant="secondary">every sheet</Badge>
                      ) : null}
                    </div>
                    <p className="mb-3 text-xs text-muted-foreground">
                      {goal.statement}
                    </p>

                    <div className="grid grid-cols-5 gap-2">
                      {goal.days.map((day) => (
                        <button
                          key={day.date}
                          type="button"
                          onClick={() => setEditing(day.date)}
                          className={`rounded-md border p-2 text-left text-xs transition hover:border-primary ${
                            day.day_status_label
                              ? "border-amber-300 bg-amber-50"
                              : day.entries.length > 0
                                ? "border-teal-300 bg-teal-50"
                                : ""
                          }`}
                        >
                          <span className="block font-semibold">
                            {day.weekday.slice(0, 3)}
                          </span>
                          <span className="block text-muted-foreground">
                            {day.date.slice(5)}
                          </span>
                          <span className="mt-1 block">
                            {dayLabel(day, goal) || "—"}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {editing && options && sheet && !groupsQuery.isPending ? (
        <DayDialog
          goals={goals}
          date={editing}
          levels={options.prompt_levels}
          statuses={options.day_statuses}
          grade={sheet.student_grade ?? null}
          locked={
            !canWrite ||
            Boolean(sheet.locked_through && editing <= sheet.locked_through)
          }
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

type Draft = {
  /** Why nothing was recorded for this goal today, if so. */
  status: string | null;
  items: Record<
    number,
    { attempts: (string | null)[]; fields: Record<string, string> }
  >;
};

/** "Nov 9 – 13, 2026": the Monday to Friday a date falls in. */
function weekOfLabel(iso: string): string {
  const day = new Date(`${iso}T00:00:00Z`);
  const monday = new Date(day);
  monday.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  const friday = new Date(monday);
  friday.setUTCDate(monday.getUTCDate() + 4);
  const month = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  const end =
    month(friday) === month(monday)
      ? `${friday.getUTCDate()}`
      : `${month(friday)} ${friday.getUTCDate()}`;
  return `${month(monday)} ${monday.getUTCDate()} – ${end}, ${friday.getUTCFullYear()}`;
}

/** A field that asks for the student's grade — filled from their profile. */
function isGradeField(field: { key: string; label: string }): boolean {
  return /grade/i.test(field.key) || /grade/i.test(field.label);
}

/** What a goal's day already holds, as the form edits it. */
function draftOf(
  goal: WeekGoalSheet,
  date: string,
  grade: string | null,
): Draft {
  const day = goal.days.find((value) => value.date === date);
  /* A day nothing was saved on starts with the student's grade written in;
     a saved day shows what was saved, even if that was left blank. */
  const fresh = (day?.entries ?? []).length === 0;
  const items: Draft["items"] = {};
  for (const item of goal.items) {
    const entries = (day?.entries ?? []).filter(
      (entry) => entry.item_id === item.id,
    );
    items[item.id] = {
      attempts: Array.from({ length: item.attempts }, (_, index) => {
        const entry = entries.find(
          (value) => value.attempt_no === index + 1 && value.field_key === null,
        );
        if (!entry) return null;
        return (
          entry.prompt_code ??
          (entry.number_value == null ? null : String(entry.number_value))
        );
      }),
      fields: Object.fromEntries(
        item.extra_fields.map((field) => {
          const entry = entries.find((value) => value.field_key === field.key);
          const saved =
            entry?.text_value ??
            (entry?.number_value == null ? "" : String(entry.number_value));
          return [
            field.key,
            !saved && fresh && grade && isGradeField(field) ? grade : saved,
          ];
        }),
      ),
    };
  }
  return { status: day?.day_status ?? null, items };
}

/** The save calls for one goal's day — the same shape the app sends. */
function savesFor(goal: WeekGoalSheet, date: string, draft: Draft) {
  // A day off replaces the day: every item is cleared, then one row says why.
  if (draft.status) {
    return [
      ...goal.items.map((item) => ({
        student_goal_id: goal.student_goal_id,
        item_id: item.id,
        date,
        attempts: [],
        fields: [],
      })),
      {
        student_goal_id: goal.student_goal_id,
        item_id: null,
        date,
        attempts: [],
        fields: [],
        day_status: draft.status,
      },
    ];
  }
  return [
    {
      student_goal_id: goal.student_goal_id,
      item_id: null,
      date,
      attempts: [],
      fields: [],
    },
    ...goal.items.map((item) => {
      const value = draft.items[item.id] ?? { attempts: [], fields: {} };
      return {
        student_goal_id: goal.student_goal_id,
        item_id: item.id,
        date,
        attempts: value.attempts.map((attempt, index) =>
          item.input_type === INPUT_TYPE.NUMBER
            ? {
                attempt_no: index + 1,
                number_value: attempt ? Number(attempt) : null,
              }
            : { attempt_no: index + 1, prompt_code: attempt },
        ),
        fields: item.extra_fields.map((field) => ({
          key: field.key,
          ...(field.type === "number"
            ? {
                number_value: value.fields[field.key]
                  ? Number(value.fields[field.key])
                  : null,
              }
            : { text_value: value.fields[field.key] || null }),
        })),
      };
    }),
  ];
}

/**
 * One day of the child's whole sheet.
 *
 * Every goal is here, a row per item, with the attempts side by side as small
 * button groups — the paper's "Ind / GP / VP / PP / FP" circled three times —
 * so the form reads like the sheet and a day is one save. Only the goals that
 * were touched are written back.
 */
function DayDialog({
  goals,
  date,
  levels,
  statuses,
  locked,
  grade,
  onClose,
  onSaved,
}: {
  goals: WeekGoalSheet[];
  date: string;
  levels: { code: string; label: string; min_average?: number }[];
  statuses: { code: string; label: string }[];
  /** The day sits in a quarter that has closed to this reader. */
  locked: boolean;
  /** The student's grade, written into any grade field on a fresh day. */
  grade: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [drafts, setDrafts] = useState<Record<number, Draft>>(() =>
    Object.fromEntries(
      goals.map((goal) => [goal.student_goal_id, draftOf(goal, date, grade)]),
    ),
  );
  const [touched, setTouched] = useState<Set<number>>(() => new Set());

  const change = (goalId: number, next: (draft: Draft) => Draft) => {
    setDrafts((current) => ({
      ...current,
      [goalId]: next(current[goalId]!),
    }));
    setTouched((current) => new Set(current).add(goalId));
  };

  const setItem = (
    goalId: number,
    itemId: number,
    next: (item: Draft["items"][number]) => Draft["items"][number],
  ) =>
    change(goalId, (draft) => ({
      ...draft,
      items: {
        ...draft.items,
        [itemId]: next(draft.items[itemId] ?? { attempts: [], fields: {} }),
      },
    }));

  /* The whole day off at once — a field trip is a field trip for every goal. */
  const allOff = (code: string | null) => {
    setDrafts((current) =>
      Object.fromEntries(
        Object.entries(current).map(([id, draft]) => [
          id,
          { ...draft, status: code },
        ]),
      ),
    );
    setTouched(new Set(goals.map((goal) => goal.student_goal_id)));
  };
  const everyOff = goals.every(
    (goal) => drafts[goal.student_goal_id]?.status != null,
  );
  const commonStatus = everyOff
    ? (drafts[goals[0]?.student_goal_id ?? 0]?.status ?? null)
    : null;

  const [save, saving] = useOnce(async () => {
    const inputs = goals
      .filter((goal) => touched.has(goal.student_goal_id))
      .flatMap((goal) => savesFor(goal, date, drafts[goal.student_goal_id]!));
    if (inputs.length === 0) {
      onClose();
      return;
    }
    const result = await saveDaysAction(inputs);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Saved");
    onSaved();
  });

  const weekday = new Date(`${date}T00:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });

  return (
    <Dialog open onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent className="sm:max-w-[960px] data-[side=right]:sm:max-w-[960px]">
        <DialogHeader>
          <DialogTitle>{weekday}</DialogTitle>
          {/* The paper sheet is headed "Week of" — the same words here. */}
          <p className="text-sm text-muted-foreground">
            Week of {weekOfLabel(date)}
          </p>
        </DialogHeader>

        <div className="space-y-3">
          <DayFilledBy goals={goals} date={date} />
          {locked ? (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              This quarter is closed. Only the school office can change these
              entries now.
            </p>
          ) : null}

          {/* The whole day off, for every goal. */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-muted-foreground">
              Whole day:
            </span>
            {statuses.map((status) => {
              const active = commonStatus === status.code;
              return (
                <button
                  key={status.code}
                  type="button"
                  onClick={() => allOff(active ? null : status.code)}
                  className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${
                    active ? "border-amber-400 bg-amber-100" : ""
                  }`}
                >
                  {status.label}
                </button>
              );
            })}
          </div>

          {/* What the codes mean, once, above every table. */}
          <p className="text-xs text-muted-foreground">
            {levels
              .map((level) => `${level.code} = ${level.label}`)
              .join(" · ")}
          </p>

          {goals.map((goal) => {
            const draft = drafts[goal.student_goal_id]!;
            return (
              <div key={goal.student_goal_id} className="rounded-md border">
                <div className="flex items-start justify-between gap-3 border-b bg-muted/40 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">
                      {goal.template_name}
                    </p>
                    {/* The goal itself, so the person filling it in knows
                        what each row is measuring. */}
                    {goal.statement ? (
                      <p className="text-xs text-muted-foreground">
                        {goal.statement}
                      </p>
                    ) : null}
                    <SaveHistory
                      history={
                        goal.days.find((day) => day.date === date)?.history ??
                        []
                      }
                    />
                  </div>
                  {/* Why this one goal has nothing today, if so. */}
                  <select
                    value={draft.status ?? ""}
                    onChange={(event) =>
                      change(goal.student_goal_id, (current) => ({
                        ...current,
                        status: event.target.value || null,
                      }))
                    }
                    className="h-7 rounded-md border bg-background px-2 text-xs"
                    aria-label={`Day off for ${goal.template_name}`}
                  >
                    <option value="">Recorded</option>
                    {statuses.map((status) => (
                      <option key={status.code} value={status.code}>
                        {status.label}
                      </option>
                    ))}
                  </select>
                </div>

                {draft.status ? (
                  <p className="px-3 py-2 text-xs text-muted-foreground">
                    Marked off — left out of the averages.
                  </p>
                ) : (
                  <GoalDayTable
                    goal={goal}
                    draft={draft}
                    levels={levels}
                    onItem={(itemId, next) =>
                      setItem(goal.student_goal_id, itemId, next)
                    }
                  />
                )}
              </div>
            );
          })}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving || locked}>
            {saving ? "Saving…" : "Save day"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Who filled in this day, and when — the latest save on any of its goals.
 *
 * The office reads a day back and the first question is "who did this". Each
 * goal still says it underneath; this is the answer for the whole day at once.
 */
function DayFilledBy({
  goals,
  date,
}: {
  goals: WeekGoalSheet[];
  date: string;
}) {
  const saves = goals.flatMap(
    (goal) =>
      goal.days
        .find((day) => day.date === date)
        ?.history?.filter((save) => save.current) ?? [],
  );
  const total = goals.filter((goal) =>
    goal.days.find((day) => day.date === date && day.entries.length > 0),
  ).length;
  if (saves.length === 0) {
    return (
      <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
        Not filled in yet.
      </p>
    );
  }
  const latest = [...saves].sort((a, b) => b.at.localeCompare(a.at))[0]!;
  const people = [...new Set(saves.map((save) => save.by ?? "someone"))];
  return (
    <p className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
      Filled in by <span className="font-semibold">{people.join(", ")}</span>
      {" · "}last saved {savedAt(latest.at)}
      {" · "}
      {total} of {goals.length} goal{goals.length === 1 ? "" : "s"} recorded
    </p>
  );
}

/** `2026-11-03T14:14:00Z` → `Nov 3, 2:14 PM`, in the reader's own clock. */
function savedAt(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Who recorded this day, and how many times it was changed.
 *
 * The office reads these numbers back months later; "who wrote 80% here" has
 * to have an answer. The earlier versions are listed on request.
 */
function SaveHistory({
  history,
}: {
  history: NonNullable<WeekGoalSheet["days"][number]["history"]>;
}) {
  const [open, setOpen] = useState(false);
  const latest = history[0];
  if (!latest) return null;
  const earlier = history.slice(1);
  return (
    <div className="mt-1 text-[11px] text-muted-foreground">
      {latest.current ? "Saved by" : "Cleared after a save by"}{" "}
      {latest.by ?? "someone"} · {savedAt(latest.at)}
      {earlier.length > 0 ? (
        <>
          {" · "}
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => setOpen((value) => !value)}
          >
            changed {earlier.length}×
          </button>
          {open ? (
            <ul className="mt-1 space-y-0.5">
              {earlier.map((save) => (
                <li key={`${save.at}${save.by}`}>
                  Earlier: {save.by ?? "someone"} · {savedAt(save.at)}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/**
 * A percentage read as a prompt level — over 85 is IND, over 65 GP, and so on,
 * by the thresholds the school keeps (`min_average`).
 */
function levelFor(
  value: string | null | undefined,
  levels: { code: string; label: string; min_average?: number }[],
): { code: string; label: string } | null {
  if (value == null || value === "") return null;
  const score = Number(value);
  if (!Number.isFinite(score)) return null;
  return (
    [...levels]
      .filter((level) => level.min_average != null)
      .sort((a, b) => b.min_average! - a.min_average!)
      .find((level) => score >= level.min_average!) ?? null
  );
}

/**
 * One goal's day as a table — the paper's grid.
 *
 * A row per item, a column per try, and the prompt levels as a small button
 * group in each cell; the IXL-style extra values get columns of their own at
 * the end. Read across a row, it is the line on the school's sheet.
 */
function GoalDayTable({
  goal,
  draft,
  levels,
  onItem,
}: {
  goal: WeekGoalSheet;
  draft: Draft;
  levels: { code: string; label: string; min_average?: number }[];
  onItem: (
    itemId: number,
    next: (item: Draft["items"][number]) => Draft["items"][number],
  ) => void;
}) {
  const tries = Math.max(
    1,
    ...goal.items
      .filter((item) => item.input_type !== INPUT_TYPE.NUMBER)
      .map((item) => item.attempts),
  );
  const fields = goal.items
    .flatMap((item) => item.extra_fields)
    .filter(
      (field, index, all) =>
        all.findIndex((other) => other.key === field.key) === index,
    );
  const cell = "border-b px-2 py-1.5 align-middle";

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-muted/20 text-left text-muted-foreground">
            <th className={`${cell} font-medium`}>Item</th>
            {/* "Try 1" only means something when there is a Try 2. */}
            {tries === 1 ? (
              <th className={`${cell} font-medium`}>Score</th>
            ) : (
              Array.from({ length: tries }, (_, index) => (
                <th key={index} className={`${cell} font-medium`}>
                  Try {index + 1}
                </th>
              ))
            )}
            {fields.map((field) => (
              <th key={field.key} className={`${cell} font-medium`}>
                {field.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {goal.items.map((item) => {
            const value = draft.items[item.id] ?? { attempts: [], fields: {} };
            return (
              <tr key={item.id}>
                <td className={`${cell} font-medium whitespace-nowrap`}>
                  {item.title}
                </td>

                {item.input_type === INPUT_TYPE.NUMBER ? (
                  <td className={cell} colSpan={tries}>
                    <div className="flex items-center gap-1">
                      <Input
                        inputMode="numeric"
                        className="h-7 w-20 text-xs"
                        placeholder="%"
                        aria-label={`${item.title} percentage`}
                        value={value.attempts[0] ?? ""}
                        onChange={(event) => {
                          const digits = event.target.value
                            .replace(/\D/g, "")
                            .slice(0, 3);
                          onItem(item.id, (current) => {
                            const attempts = [...current.attempts];
                            attempts[0] =
                              digits && Number(digits) > 100 ? "100" : digits;
                            return { ...current, attempts };
                          });
                        }}
                      />
                      <span className="text-muted-foreground">%</span>
                      {/* The level the sheet reads that score as. */}
                      {levelFor(value.attempts[0], levels) ? (
                        <span
                          className="ml-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold"
                          title={levelFor(value.attempts[0], levels)?.label}
                        >
                          {levelFor(value.attempts[0], levels)?.code}
                        </span>
                      ) : null}
                    </div>
                  </td>
                ) : (
                  Array.from({ length: tries }, (_, index) => (
                    <td key={index} className={cell}>
                      {index < item.attempts ? (
                        <div
                          className="inline-flex overflow-hidden rounded-md border"
                          role="group"
                          aria-label={`${item.title}, try ${index + 1}`}
                        >
                          {levels.map((level) => {
                            const active = value.attempts[index] === level.code;
                            return (
                              <button
                                key={level.code}
                                type="button"
                                title={level.label}
                                onClick={() =>
                                  onItem(item.id, (current) => {
                                    const attempts = [...current.attempts];
                                    attempts[index] = active
                                      ? null
                                      : level.code;
                                    return { ...current, attempts };
                                  })
                                }
                                className={`border-r px-1.5 py-0.5 text-[11px] font-semibold last:border-r-0 ${
                                  active
                                    ? "bg-primary text-primary-foreground"
                                    : "hover:bg-muted"
                                }`}
                              >
                                {level.code}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  ))
                )}

                {fields.map((field) => (
                  <td key={field.key} className={cell}>
                    {item.extra_fields.some((own) => own.key === field.key) ? (
                      <Input
                        className="h-7 w-32 text-xs"
                        aria-label={`${item.title} ${field.label}`}
                        value={value.fields[field.key] ?? ""}
                        onChange={(event) =>
                          onItem(item.id, (current) => ({
                            ...current,
                            fields: {
                              ...current.fields,
                              [field.key]: event.target.value,
                            },
                          }))
                        }
                      />
                    ) : null}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------ every student ------------------------------ */

const STATE_STYLE: Record<RosterDay["state"], string> = {
  done: "border-emerald-300 bg-emerald-50 text-emerald-800",
  partial: "border-amber-300 bg-amber-50 text-amber-900",
  pending: "border-rose-300 bg-rose-50 text-rose-800",
  absent: "border-slate-300 bg-slate-100 text-slate-700",
  off: "border-slate-300 bg-slate-100 text-slate-700",
  upcoming: "border-dashed border-border text-muted-foreground",
  none: "border-transparent text-muted-foreground",
};

/** The day a bulk mark starts on: today if it is in the week, else the last day that has come. */
function defaultDay(roster: WeekRoster): string {
  const now = isoOf(new Date());
  const past = roster.days.filter((day) => day <= now);
  return past.includes(now)
    ? now
    : (past[past.length - 1] ?? roster.days[0] ?? "");
}

/** What a day's chip says — words as well as colour, so neither is needed alone. */
function stateText(day: RosterDay): string {
  switch (day.state) {
    case "done":
      return "Done";
    case "partial":
      return `${day.done}/${day.total}`;
    case "pending":
      return "Pending";
    case "absent":
    case "off":
      return day.label ?? "Off";
    case "upcoming":
      return "Upcoming";
    default:
      return "—";
  }
}

/**
 * The week for every student, before any one is opened.
 *
 * A row per student and assessment in the week's quarter, and a chip for each
 * day saying whether it was filled in. Clicking a row opens that student's
 * sheet on that assessment. Enrolled students with no assessment this quarter
 * are listed too, because that is the first gap to close.
 */
function WeekRosterTable({
  query,
  search,
  onOpen,
  statuses,
}: {
  query: {
    data: WeekRoster | { error: string } | undefined;
    isPending: boolean;
    refetch: () => unknown;
  };
  search: string;
  onOpen: (
    row: { kid_id: number; group_id: number | null; student_name?: string },
    date?: string,
  ) => void;
  statuses: { code: string; label: string }[];
}) {
  /* Filling in a day is Write on the weekly sheet for a written role. */
  const canWrite = useCan("goal_week", "write") ?? true;
  const [show, setShow] = useState<"all" | "pending" | "none">("all");
  /*
   * Several students marked at once — the class that went on a field trip,
   * everybody out on a snow day. Rows are chosen by their assessment.
   */
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [bulkDay, setBulkDay] = useState("");
  const [bulkStatus, setBulkStatus] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [marking, setMarking] = useState(false);
  const togglePick = (groupId: number) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  const applyStatus = async () => {
    const loaded = query.data && !("error" in query.data) ? query.data : null;
    const day = bulkDay || (loaded ? defaultDay(loaded) : "");
    if (!day || !bulkStatus) {
      toast.error("Choose the day and the status.");
      return;
    }
    setMarking(true);
    const result = await markDayStatusAction({
      group_ids: [...picked],
      date: day,
      day_status: bulkStatus,
      overwrite,
    });
    setMarking(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(
      `Marked ${result.students} student${result.students === 1 ? "" : "s"}` +
        (result.skipped > 0
          ? ` · ${result.skipped} goal${result.skipped === 1 ? "" : "s"} already filled in were left as they were`
          : ""),
    );
    setPicked(new Set());
    void query.refetch();
  };
  const roster = query.data && !("error" in query.data) ? query.data : null;
  const error = query.data && "error" in query.data ? query.data.error : null;
  const now = isoOf(new Date());

  if (error) {
    return (
      <div className="space-y-2 rounded-lg border p-6 text-center text-sm">
        <p>{error}</p>
        <Button
          size="sm"
          variant="outline"
          onClick={() => void query.refetch()}
        >
          Try again
        </Button>
      </div>
    );
  }
  if (!roster) {
    return (
      <div className="space-y-2">
        {[0, 1, 2, 3, 4].map((row) => (
          <Skeleton key={row} className="h-12 w-full" />
        ))}
      </div>
    );
  }
  if (!roster.quarter) {
    return (
      <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
        This week is outside every quarter on file. Pick a date inside the
        school year, or add the quarter under Goal Setup → School years.
      </div>
    );
  }

  const term = search.trim().toLowerCase();
  const rows = roster.rows.filter(
    (row) =>
      (!term ||
        row.student_name.toLowerCase().includes(term) ||
        (row.room_name ?? "").toLowerCase().includes(term)) &&
      (show === "all" ||
        (show === "pending" && row.pending > 0) ||
        (show === "none" && row.group_id === null)),
  );
  const counts = {
    pending: roster.rows.filter((row) => row.pending > 0).length,
    none: roster.rows.filter((row) => row.group_id === null).length,
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">
          {roster.quarter.name} · Week of {weekOfLabel(roster.week_of)}
        </p>
        <div className="flex rounded-md border p-0.5">
          {(
            [
              ["all", `All (${roster.rows.length})`],
              ["pending", `Pending (${counts.pending})`],
              ["none", `No assessment (${counts.none})`],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setShow(value)}
              className={`rounded px-3 py-1 text-xs font-medium ${
                show === value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {picked.size > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 p-2 text-sm">
          <span className="px-1 font-medium">{picked.size} selected</span>
          <select
            aria-label="Day"
            value={bulkDay || defaultDay(roster)}
            onChange={(event) => setBulkDay(event.target.value)}
            className="h-8 rounded-md border bg-background px-2 text-xs"
          >
            {roster.days
              .filter((day) => day <= now)
              .map((day) => (
                <option key={day} value={day}>
                  {new Date(`${day}T00:00:00`).toLocaleDateString("en-US", {
                    weekday: "long",
                    month: "short",
                    day: "numeric",
                  })}
                </option>
              ))}
          </select>
          <select
            aria-label="Status"
            value={bulkStatus}
            onChange={(event) => setBulkStatus(event.target.value)}
            className="h-8 rounded-md border bg-background px-2 text-xs"
          >
            <option value="">Choose a status…</option>
            {statuses.map((status) => (
              <option key={status.code} value={status.code}>
                {status.label}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={overwrite}
              onChange={(event) => setOverwrite(event.target.checked)}
            />
            Also replace days already filled in
          </label>
          <Button
            size="sm"
            disabled={marking || !bulkStatus || !canWrite}
            onClick={() => void applyStatus()}
          >
            {marking ? "Marking…" : "Mark"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setPicked(new Set())}
          >
            Clear
          </Button>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="w-10 px-3 py-2 text-left">
                <input
                  type="checkbox"
                  aria-label="Select every student shown"
                  checked={
                    rows.some((row) => row.group_id) &&
                    rows
                      .filter((row) => row.group_id)
                      .every((row) => picked.has(row.group_id!))
                  }
                  onChange={(event) =>
                    setPicked(
                      event.target.checked
                        ? new Set(
                            rows
                              .filter((row) => row.group_id)
                              .map((row) => row.group_id!),
                          )
                        : new Set(),
                    )
                  }
                />
              </th>
              <th className="min-w-48 px-3 py-2 text-left font-medium">
                Student
              </th>
              <th className="min-w-44 px-3 py-2 text-left font-medium">
                Assessment
              </th>
              {roster.days.map((day) => (
                <th
                  key={day}
                  className={`px-2 py-2 text-left font-medium whitespace-nowrap ${
                    day === now ? "text-foreground" : ""
                  }`}
                >
                  {new Date(`${day}T00:00:00`).toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "numeric",
                    day: "numeric",
                  })}
                </th>
              ))}
              <th className="px-3 py-2 text-left font-medium">To fill</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={roster.days.length + 4}
                  className="px-3 py-8 text-center text-muted-foreground"
                >
                  {roster.rows.length === 0
                    ? "No students to show for this week."
                    : "No student matches."}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={`${row.kid_id}:${row.group_id ?? 0}`}
                  className="cursor-pointer border-t hover:bg-muted/40"
                  onClick={() => onOpen(row)}
                >
                  <td
                    className="px-3 py-2"
                    onClick={(event) => event.stopPropagation()}
                  >
                    {row.group_id ? (
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.student_name}`}
                        checked={picked.has(row.group_id)}
                        onChange={() => togglePick(row.group_id!)}
                      />
                    ) : null}
                  </td>
                  <td className="px-3 py-2">
                    <p className="font-medium">{row.student_name}</p>
                    {row.room_name ? (
                      <p className="text-xs text-muted-foreground">
                        {row.room_name}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">
                    {row.group_id ? (
                      <>
                        <p>{row.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {row.goal_count} goal{row.goal_count === 1 ? "" : "s"}
                        </p>
                      </>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        No assessment this quarter
                      </span>
                    )}
                  </td>
                  {row.days.map((day) => (
                    <td
                      key={day.date}
                      className={`px-2 py-2 ${day.date === now ? "bg-muted/30" : ""}`}
                    >
                      {row.group_id ? (
                        /* A day that has come opens straight into filling it
                           in; one still ahead, or with no goal running, only
                           opens the student. */
                        day.state === "upcoming" || day.state === "none" ? (
                          <span
                            className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${STATE_STYLE[day.state]}`}
                          >
                            {stateText(day)}
                          </span>
                        ) : (
                          <button
                            type="button"
                            className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap hover:ring-2 hover:ring-primary/40 ${STATE_STYLE[day.state]}`}
                            title={`${
                              day.total
                                ? `${day.done} of ${day.total} goals recorded. `
                                : ""
                            }Click to fill in this day.`}
                            onClick={(event) => {
                              event.stopPropagation();
                              onOpen(row, day.date);
                            }}
                          >
                            {stateText(day)}
                          </button>
                        )
                      ) : null}
                    </td>
                  ))}
                  <td className="px-3 py-2 tabular-nums">
                    {row.group_id ? (
                      row.pending > 0 ? (
                        <Badge variant="outline">
                          {row.pending} day{row.pending === 1 ? "" : "s"}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          Up to date
                        </span>
                      )
                    ) : null}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Find a student and pick them, in one field.
 *
 * Typing filters the week's list beneath and drops down the matching names;
 * choosing one opens that student. Arrow keys and Enter work as in any picker.
 */
function StudentSearch({
  students,
  value,
  onChange,
  onPick,
}: {
  students: { id: number; name: string }[];
  value: string;
  onChange: (value: string) => void;
  onPick: (student: { id: number; name: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const term = value.trim().toLowerCase();
  const matches = students
    .filter((student) => student.name.toLowerCase().includes(term))
    .slice(0, 8);

  const pick = (student: { id: number; name: string }) => {
    onPick(student);
    setOpen(false);
  };

  return (
    <div className="relative w-full sm:w-64">
      <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={(event) => {
          event.target.select();
          setOpen(true);
        }}
        // Late enough for a click on an option to land first.
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(event) => {
          if (!open || matches.length === 0) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((index) => Math.min(index + 1, matches.length - 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((index) => Math.max(index - 1, 0));
          } else if (event.key === "Enter") {
            event.preventDefault();
            const chosen = matches[active];
            if (chosen) pick(chosen);
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
        placeholder="Search or choose a student…"
        className="pl-9"
        role="combobox"
        aria-expanded={open}
        aria-controls="student-search-list"
        aria-autocomplete="list"
      />
      {open && matches.length > 0 ? (
        <ul
          id="student-search-list"
          role="listbox"
          className="absolute top-full right-0 left-0 z-20 mt-1 max-h-72 overflow-y-auto rounded-md border bg-popover p-1 shadow-md"
        >
          {matches.map((student, index) => (
            <li
              key={student.id}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(student)}
              onMouseEnter={() => setActive(index)}
              className={`cursor-pointer rounded px-2 py-1.5 text-sm ${
                index === active ? "bg-muted" : ""
              }`}
            >
              {student.name}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
