"use client";

/**
 * Every child's goals for a year on one screen.
 *
 * A row per child, a column per quarter, the year last. A row opens into the
 * child's goals with the same columns, and any goal opens into its full report.
 * The numbers are the ones each child's report prints for the same dates.
 */
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FileText,
  Search,
} from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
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
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  getReportAction,
  goalOptionsAction,
  goalOverviewAction,
} from "../actions";
import type {
  OverviewCell,
  OverviewStudent,
} from "../services/goal-overview.service";
import type { GoalReport } from "../services/goal-report.service";
import { GOAL_STATUS } from "../types";
import {
  GoalQuarterBars,
  GoalSheetGrid,
  GoalYearChart,
} from "./goal-sheet-grid";
import { StudentYearDialog } from "./student-year-dialog";

/** Days without an entry before a child with active goals is flagged. */
const QUIET_DAYS = 7;

/* Higher reads darker, one hue — the level is a magnitude, not a category. */
const LEVEL_TONE: Record<string, string> = {
  IND: "bg-emerald-200 text-emerald-950",
  GP: "bg-emerald-100 text-emerald-950",
  VP: "bg-emerald-50 text-emerald-950",
  PP: "bg-slate-100 text-slate-900",
  FP: "bg-slate-200 text-slate-900",
};

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, "0")}-${`${now.getDate()}`.padStart(2, "0")}`;
}

function daysSince(iso: string, today: string): number {
  return Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) /
      86_400_000,
  );
}

/** `YYYY-MM-DD` → `9/8/25`. */
function shortDate(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `${Number(month)}/${Number(day)}/${year?.slice(2)}`;
}

function Score({ cell, muted }: { cell?: OverviewCell; muted?: boolean }) {
  if (!cell || cell.average == null) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums",
        cell.prompt_level ? LEVEL_TONE[cell.prompt_level] : "bg-muted",
        muted && "opacity-70",
      )}
      title={`${cell.days} day${cell.days === 1 ? "" : "s"} recorded`}
    >
      {Math.round(cell.average)}%
      {cell.prompt_level ? <span>{cell.prompt_level}</span> : null}
    </span>
  );
}

function needsAttention(student: OverviewStudent, today: string): boolean {
  const active = student.goals.some((g) => g.status === GOAL_STATUS.ACTIVE);
  if (!active) return false;
  return (
    student.last_entry === null ||
    daysSince(student.last_entry, today) > QUIET_DAYS
  );
}

/** Who saved the last entry, under its date. */
function SavedBy({ name }: { name: string | null }) {
  if (!name) return null;
  return (
    <span className="block text-[11px] text-muted-foreground">by {name}</span>
  );
}

/** An icon button that says what it does on hover. */
function IconAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon"
            variant="outline"
            className="size-8"
            aria-label={label}
            onClick={(event) => {
              event.stopPropagation();
              onClick();
            }}
          >
            {children}
          </Button>
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

const STATUS_LABEL: Record<number, string> = {
  [GOAL_STATUS.ACTIVE]: "Working on",
  [GOAL_STATUS.COMPLETED]: "Completed",
  [GOAL_STATUS.STOPPED]: "Deactivated",
};

/**
 * Every student's assessments for a year — the Assessments page.
 *
 * `headerAction` is the page's own button (New assessment). `onOpenAssessment`
 * and `onDuplicate` hand an assessment back to the page, which owns the
 * dialogs that change one; without them the rows only read.
 */
export function GoalOverviewView({
  headerAction,
  onOpenAssessment,
  onDuplicate,
}: {
  headerAction?: ReactNode;
  onOpenAssessment?: (id: number) => void;
  onDuplicate?: (id: number) => void;
} = {}) {
  const [yearId, setYearId] = useState("");
  /* Which assessments show, by where they stand. */
  const [status, setStatus] = useState<"all" | number>("all");
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<"all" | "attention">("all");
  const [open, setOpen] = useState<Set<number>>(new Set());
  const today = todayIso();

  const optionsQuery = useQuery({
    queryKey: ["goal-options"],
    queryFn: goalOptionsAction,
  });
  const years = useMemo(
    () =>
      optionsQuery.data && !("error" in optionsQuery.data)
        ? optionsQuery.data.years
        : [],
    [optionsQuery.data],
  );
  const yearItems = useMemo(
    () => years.map((y) => ({ value: String(y.id), label: y.name })),
    [years],
  );
  const chosenYear =
    yearId || String(years.find((y) => y.is_default)?.id ?? years[0]?.id ?? "");

  const overviewQuery = useQuery({
    queryKey: ["goal-overview", chosenYear],
    queryFn: () => goalOverviewAction(Number(chosenYear)),
    enabled: Boolean(chosenYear),
  });
  const overview =
    overviewQuery.data && !("error" in overviewQuery.data)
      ? overviewQuery.data
      : null;
  const loadError =
    overviewQuery.data && "error" in overviewQuery.data
      ? overviewQuery.data.error
      : null;

  const students = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (overview?.students ?? [])
      .map((s) =>
        status === "all"
          ? s
          : {
              ...s,
              assessments: s.assessments.filter((a) => a.status === status),
            },
      )
      .filter(
        (s) =>
          s.assessments.length > 0 &&
          (!term || s.name.toLowerCase().includes(term)) &&
          (show === "all" || needsAttention(s, today)),
      );
  }, [overview, search, show, status, today]);

  const totals = useMemo(() => {
    const all = overview?.students ?? [];
    return {
      students: all.length,
      goals: all.reduce((n, s) => n + s.goals.length, 0),
      mastered: all.reduce((n, s) => n + s.mastered, 0),
      attention: all.filter((s) => needsAttention(s, today)).length,
    };
  }, [overview, today]);

  const currentQuarter = overview?.quarters.find(
    (q) => q.start_date <= today && q.end_date >= today,
  )?.id;

  /* Which assessments are open, by `kid:assessment`. */
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const toggleGroup = (key: string) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const toggle = (kidId: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(kidId)) next.delete(kidId);
      else next.add(kidId);
      return next;
    });

  /* A child's whole year — every goal, the workbook's sheets as tabs. */
  const [yearOf, setYearOf] = useState<OverviewStudent | null>(null);
  /* One assessment of a child's, the same way. */
  const [assessmentView, setAssessmentView] = useState<{
    student: string;
    title: string;
    goals: OverviewStudent["goals"];
  } | null>(null);

  /* One goal's full sheet, the same one Assessments opens. */
  const [report, setReport] = useState<GoalReport | null>(null);
  const [loadingReport, setLoadingReport] = useState<number | null>(null);
  const openReport = (goalId: number) => {
    setLoadingReport(goalId);
    void getReportAction(goalId).then((result) => {
      setLoadingReport(null);
      if ("error" in result) return toast.error(result.error);
      setReport(result);
    });
  };

  const columns = (overview?.quarters.length ?? 4) + 5;

  return (
    <TooltipProvider delay={100}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            items={yearItems}
            value={chosenYear}
            onValueChange={(value) => {
              setYearId(value ?? "");
              setOpen(new Set());
            }}
          >
            <SelectTrigger className="w-44">
              <SelectValue placeholder="School year" />
            </SelectTrigger>
            <SelectContent>
              {yearItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="relative w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search a student"
              className="pl-8"
            />
          </div>

          <div className="flex rounded-md border p-0.5">
            {(
              [
                ["all", "All students"],
                ["attention", `No data in ${QUIET_DAYS}+ days`],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setShow(value)}
                className={cn(
                  "rounded px-3 py-1 text-xs font-medium",
                  show === value
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex rounded-md border p-0.5">
            {(
              [
                ["all", "All"],
                [GOAL_STATUS.ACTIVE, "Working on"],
                [GOAL_STATUS.COMPLETED, "Completed"],
                [GOAL_STATUS.STOPPED, "Deactivated"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={label}
                type="button"
                onClick={() => setStatus(value)}
                className={cn(
                  "rounded px-3 py-1 text-xs font-medium",
                  status === value
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {headerAction ? <div className="ml-auto">{headerAction}</div> : null}
        </div>

        {overview ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ["Students with goals", totals.students],
              ["Goals this year", totals.goals],
              ["Goals mastered", totals.mastered],
              [`No data in ${QUIET_DAYS}+ days`, totals.attention],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border bg-card p-3">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="text-2xl font-bold tabular-nums">{value}</p>
              </div>
            ))}
          </div>
        ) : null}

        {loadError ? (
          <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
            {loadError}
          </p>
        ) : !overview ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="min-w-56 px-3 py-2 text-left font-medium">
                    Student
                  </th>
                  {overview.quarters.map((q) => (
                    <th
                      key={q.id}
                      className={cn(
                        "px-3 py-2 text-left font-medium whitespace-nowrap",
                        q.id === currentQuarter && "text-foreground",
                      )}
                    >
                      {q.name}
                      <span className="block text-[11px] font-normal">
                        {shortDate(q.start_date)} – {shortDate(q.end_date)}
                      </span>
                    </th>
                  ))}
                  <th className="px-3 py-2 text-left font-medium">
                    {overview.year.name}
                  </th>
                  <th className="px-3 py-2 text-left font-medium">Mastered</th>
                  <th className="px-3 py-2 text-left font-medium">
                    Last entry
                  </th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {students.length === 0 ? (
                  <tr>
                    <td
                      colSpan={columns}
                      className="px-3 py-8 text-center text-muted-foreground"
                    >
                      {overview.students.length === 0
                        ? `No goals were given in ${overview.year.name}.`
                        : "No student matches."}
                    </td>
                  </tr>
                ) : (
                  students.map((student) => {
                    const isOpen = open.has(student.kid_id);
                    const flagged = needsAttention(student, today);
                    return (
                      <Fragment key={student.kid_id}>
                        <tr
                          className="cursor-pointer border-t hover:bg-muted/40"
                          onClick={() => toggle(student.kid_id)}
                        >
                          <td className="px-3 py-2 font-medium">
                            <span className="flex items-center gap-1.5">
                              {isOpen ? (
                                <ChevronDown className="size-4 text-muted-foreground" />
                              ) : (
                                <ChevronRight className="size-4 text-muted-foreground" />
                              )}
                              {student.name}
                              <span className="text-xs font-normal text-muted-foreground">
                                {student.goals.length} goal
                                {student.goals.length === 1 ? "" : "s"}
                              </span>
                            </span>
                          </td>
                          {overview.quarters.map((q) => (
                            <td
                              key={q.id}
                              className={cn(
                                "px-3 py-2",
                                q.id === currentQuarter && "bg-muted/30",
                              )}
                            >
                              <Score cell={student.quarters[q.id]} />
                            </td>
                          ))}
                          <td className="px-3 py-2">
                            <Score cell={student.year} />
                          </td>
                          <td className="px-3 py-2 tabular-nums">
                            {student.mastered}/{student.goals.length}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {student.last_entry
                              ? shortDate(student.last_entry)
                              : "Never"}
                            <SavedBy name={student.last_entry_by} />
                            {flagged ? (
                              <Badge variant="outline" className="ml-2">
                                Needs data
                              </Badge>
                            ) : null}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <div className="flex justify-end gap-1.5">
                              <IconAction
                                label="Full year — every goal, graphs and answers"
                                onClick={() => setYearOf(student)}
                              >
                                <FileText className="size-3.5" />
                              </IconAction>
                              {/* The year on paper, for a parent meeting. */}
                              <IconAction
                                label="Full year as PDF"
                                onClick={() =>
                                  window.open(
                                    `/api/goals/progress-report?kid_id=${student.kid_id}&year_id=${overview.year.id}`,
                                    "_blank",
                                  )
                                }
                              >
                                <Download className="size-3.5" />
                              </IconAction>
                            </div>
                          </td>
                        </tr>

                        {isOpen
                          ? student.assessments.map((assessment) => {
                              const key = `${student.kid_id}:${assessment.id ?? 0}`;
                              const shown = openGroups.has(key);
                              return (
                                <Fragment key={key}>
                                  {/* The assessment, added up from its goals. */}
                                  <tr
                                    className="cursor-pointer border-t border-dashed bg-muted/10 hover:bg-muted/30"
                                    onClick={() => toggleGroup(key)}
                                  >
                                    <td className="py-2 pr-3 pl-9">
                                      <span className="flex items-center gap-1.5 font-medium">
                                        {shown ? (
                                          <ChevronDown className="size-4 text-muted-foreground" />
                                        ) : (
                                          <ChevronRight className="size-4 text-muted-foreground" />
                                        )}
                                        {assessment.title}
                                        {assessment.status != null &&
                                        assessment.status !==
                                          GOAL_STATUS.ACTIVE ? (
                                          <Badge variant="outline">
                                            {STATUS_LABEL[assessment.status]}
                                          </Badge>
                                        ) : null}
                                        <span className="text-xs font-normal text-muted-foreground">
                                          {assessment.goals.length} goal
                                          {assessment.goals.length === 1
                                            ? ""
                                            : "s"}
                                        </span>
                                      </span>
                                      {assessment.created_at ? (
                                        <p className="pl-5.5 text-[11px] text-muted-foreground">
                                          Created{" "}
                                          {shortDate(
                                            assessment.created_at.slice(0, 10),
                                          )}
                                          {assessment.created_by
                                            ? ` by ${assessment.created_by}`
                                            : ""}
                                        </p>
                                      ) : null}
                                    </td>
                                    {overview.quarters.map((q) => (
                                      <td
                                        key={q.id}
                                        className={cn(
                                          "px-3 py-2",
                                          q.id === currentQuarter &&
                                            "bg-muted/30",
                                        )}
                                      >
                                        <Score
                                          cell={assessment.quarters[q.id]}
                                        />
                                      </td>
                                    ))}
                                    <td className="px-3 py-2">
                                      <Score cell={assessment.year} />
                                    </td>
                                    <td className="px-3 py-2 tabular-nums">
                                      {assessment.mastered}/
                                      {assessment.goals.length}
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap">
                                      {assessment.last_entry
                                        ? shortDate(assessment.last_entry)
                                        : "Never"}
                                      <SavedBy
                                        name={assessment.last_entry_by}
                                      />
                                    </td>
                                    <td className="px-3 py-2 text-right whitespace-nowrap">
                                      <div className="flex justify-end gap-1.5">
                                        {assessment.id && onOpenAssessment ? (
                                          <IconAction
                                            label="Open — edit, complete or deactivate"
                                            onClick={() =>
                                              onOpenAssessment(assessment.id!)
                                            }
                                          >
                                            <Eye className="size-3.5" />
                                          </IconAction>
                                        ) : null}
                                        {assessment.id && onDuplicate ? (
                                          <IconAction
                                            label="Duplicate for other students"
                                            onClick={() =>
                                              onDuplicate(assessment.id!)
                                            }
                                          >
                                            <Copy className="size-3.5" />
                                          </IconAction>
                                        ) : null}
                                        {/* This assessment alone — its goals
                                          as tabs, and its own page. */}
                                        <IconAction
                                          label="Report — graphs and every answer"
                                          onClick={() =>
                                            setAssessmentView({
                                              student: student.name,
                                              title: assessment.title,
                                              goals: assessment.goals,
                                            })
                                          }
                                        >
                                          <FileText className="size-3.5" />
                                        </IconAction>
                                        {assessment.id ? (
                                          <IconAction
                                            label="Download as PDF"
                                            onClick={() =>
                                              window.open(
                                                `/api/goals/progress-report?kid_id=${student.kid_id}&year_id=${overview.year.id}&group_id=${assessment.id}`,
                                                "_blank",
                                              )
                                            }
                                          >
                                            <Download className="size-3.5" />
                                          </IconAction>
                                        ) : null}
                                      </div>
                                    </td>
                                  </tr>

                                  {shown
                                    ? assessment.goals.map((goal) => (
                                        <tr
                                          key={goal.id}
                                          className="border-t border-dashed bg-muted/20"
                                        >
                                          <td className="py-2 pr-3 pl-16">
                                            <p className="font-medium">
                                              {goal.name}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                              {[
                                                goal.status ===
                                                GOAL_STATUS.COMPLETED
                                                  ? "Completed"
                                                  : goal.status ===
                                                      GOAL_STATUS.STOPPED
                                                    ? "Stopped"
                                                    : null,
                                                goal.due_date
                                                  ? `Due ${shortDate(goal.due_date)}`
                                                  : null,
                                                goal.last_entry
                                                  ? `Last entry ${shortDate(goal.last_entry)}${goal.last_entry_by ? ` by ${goal.last_entry_by}` : ""}`
                                                  : null,
                                              ]
                                                .filter(Boolean)
                                                .join(" · ")}
                                            </p>
                                          </td>
                                          {overview.quarters.map((q) => (
                                            <td
                                              key={q.id}
                                              className={cn(
                                                "px-3 py-2",
                                                q.id === currentQuarter &&
                                                  "bg-muted/30",
                                              )}
                                            >
                                              <Score
                                                cell={goal.quarters[q.id]}
                                                muted
                                              />
                                            </td>
                                          ))}
                                          <td className="px-3 py-2">
                                            <Score cell={goal.year} muted />
                                          </td>
                                          <td className="px-3 py-2 text-xs">
                                            {goal.mastered
                                              ? "Yes"
                                              : goal.mastery_days > 0
                                                ? `${goal.mastery_threshold}% × ${goal.mastery_days} days needed`
                                                : `${goal.mastery_threshold}% needed`}
                                          </td>
                                          <td className="px-3 py-2">
                                            <Button
                                              size="sm"
                                              variant="outline"
                                              disabled={
                                                loadingReport === goal.id
                                              }
                                              onClick={() =>
                                                openReport(goal.id)
                                              }
                                            >
                                              <FileText className="size-3.5" />
                                              Report
                                            </Button>
                                          </td>
                                          <td />
                                        </tr>
                                      ))
                                    : null}
                                </Fragment>
                              );
                            })
                          : null}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Each figure is the average of the goals&apos; item averages for those
          dates, read as a prompt level: IND above 85, GP above 65, VP above 45,
          PP above 25, FP above 0.
        </p>

        {assessmentView && overview ? (
          <StudentYearDialog
            open
            onOpenChange={(next) => (next ? null : setAssessmentView(null))}
            studentName={assessmentView.student}
            yearName={`${assessmentView.title} · ${overview.year.name}`}
            goals={assessmentView.goals.map((goal) => ({
              id: goal.id,
              name: goal.name,
              assessment: null,
              is_fixed: goal.is_fixed,
            }))}
          />
        ) : null}

        {yearOf && overview ? (
          <StudentYearDialog
            open
            onOpenChange={(next) => (next ? null : setYearOf(null))}
            studentName={yearOf.name}
            yearName={overview.year.name}
            goals={yearOf.goals.map((goal) => ({
              id: goal.id,
              name: goal.name,
              assessment: goal.assessment,
              is_fixed: goal.is_fixed,
            }))}
          />
        ) : null}

        <Dialog
          open={report !== null}
          onOpenChange={(next) => (next ? null : setReport(null))}
        >
          <DialogContent className="sm:max-w-[95vw] data-[side=right]:sm:max-w-[95vw]">
            <DialogHeader>
              <DialogTitle>
                {[report?.student_name, report?.goal_name]
                  .filter(Boolean)
                  .join(" — ")}
              </DialogTitle>
            </DialogHeader>
            <p className="mb-3 text-xs text-muted-foreground">
              {report?.statement}
            </p>
            {report ? (
              <div className="space-y-5">
                <GoalYearChart report={report} />
                <GoalQuarterBars report={report} />
                <GoalSheetGrid report={report} />
              </div>
            ) : null}
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() =>
                  report &&
                  window.open(
                    `/api/goals/export?ids=${report.student_goal_id}`,
                    "_blank",
                  )
                }
              >
                Download as Excel
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}
