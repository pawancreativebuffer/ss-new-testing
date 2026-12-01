"use client";

/**
 * Assessments — one row per packet, the same list the phone app shows.
 *
 * A school gives a child a set of goals in one meeting, and refers to that set
 * by name afterwards; the row is the packet, and opening it shows what is
 * inside. IXL is not in the picker — it is added to every packet by the
 * school's own arrangement, with its target set to however many goals the
 * packet holds.
 */
import { useMemo, useState, useTransition } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { ROLE, type Role } from "@/config/constants";
import { cn } from "@/lib/utils";
import { useCan } from "@/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FieldError, useOnce } from "@/shared/ui";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  createAssessmentAction,
  createAssessmentsAction,
  deleteAssessmentAction,
  getAssessmentAction,
  goalOptionsAction,
  listTemplatesAction,
  updateAssessmentAction,
} from "../actions";
import {
  GOAL_STATUS,
  type GoalGroupDetail,
  type GoalTemplateListItem,
} from "../types";
import { GoalOverviewView } from "./goal-overview-view";
import { GoalPickerDialog } from "./goal-picker-dialog";

interface Options {
  students: { id: number; name: string }[];
  rooms: { id: number; name: string; kid_ids: number[] }[];
  years: {
    id: number;
    name: string;
    is_default: boolean;
    quarters: {
      id: number;
      name: string;
      start_date: string;
      end_date: string;
    }[];
  }[];
}

export function AssessmentsView({ role }: { role: Role }) {
  const queryClient = useQueryClient();
  /* Giving and changing assessments: the office, or a written role with Admin
     on Assessments. */
  const isOffice =
    useCan("goal_assessments", "admin") ?? role === ROLE.SCHOOL_ADMIN;
  /* Editing and completing an assessment is Write; making it, duplicating,
     deactivating, bringing it back and removing it are Admin. */
  const canEdit =
    useCan("goal_assessments", "write") ?? role === ROLE.SCHOOL_ADMIN;

  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<GoalGroupDetail | null>(null);
  /* Every complaint this form has, by the field it belongs to. */
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [kidId, setKidId] = useState("");
  /*
   * Who it is for: one student, a whole class, or a hand-picked few.
   *
   * Some children in a room share goals, so one form can write the same
   * assessment for each of them. Every child still gets their own copy and is
   * scored on their own.
   */
  const [who, setWho] = useState<"one" | "class" | "many">("one");
  const [roomId, setRoomId] = useState("");
  const [pickedKids, setPickedKids] = useState<number[]>([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [title, setTitle] = useState("");
  /* The goals chosen, in the order they will sit on the sheet. */
  const [chosen, setChosen] = useState<number[]>([]);
  /* A due date of a goal's own; empty means the assessment's. */
  const [goalDue, setGoalDue] = useState<Record<number, string>>({});
  const [pickerOpen, setPickerOpen] = useState(false);
  /*
   * When the goals are due.
   *
   * Every goal in one assessment is worked towards the same date, so it is
   * asked once here rather than on each goal. Left empty, the term's own end
   * date stands — which is what the school means by "this quarter".
   */
  const [dueDate, setDueDate] = useState("");
  /* Which year and quarter it is written for — the quarter gives its dates. */
  const [yearId, setYearId] = useState("");
  /* The quarters chosen, as ids — `null` until somebody picks (today's
     quarter is used), `[]` for the whole year. */
  const [quarterPick, setQuarterPick] = useState<string[] | null>(null);

  const optionsQuery = useQuery({
    queryKey: ["goal-options"],
    queryFn: goalOptionsAction,
  });

  const templateQuery = useQuery({
    queryKey: ["goal-templates", "options"],
    queryFn: () => listTemplatesAction({ page: 1 }),
  });

  const options: Options | null =
    optionsQuery.data && !("error" in optionsQuery.data)
      ? {
          students: optionsQuery.data.students,
          rooms: optionsQuery.data.rooms,
          years: optionsQuery.data.years,
        }
      : null;

  const studentItems = useMemo(
    () =>
      (options?.students ?? []).map((student) => ({
        value: String(student.id),
        label: student.name,
      })),
    [options?.students],
  );

  const templates: GoalTemplateListItem[] =
    templateQuery.data && !("error" in templateQuery.data)
      ? templateQuery.data.items.filter((template) => template.status === 1)
      : [];

  /* The year's list and anything else that counts assessments. */
  const load = () => {
    void queryClient.invalidateQueries({ queryKey: ["goal-groups"] });
    void queryClient.invalidateQueries({ queryKey: ["goal-overview"] });
    void queryClient.invalidateQueries({ queryKey: ["goal-roster"] });
  };

  const activeYear = options?.years.find((year) => year.is_default) ?? null;
  /*
   * The year and quarter, chosen — starting on the year in use and the
   * quarter today falls in, so the usual case is already filled in.
   */
  const todayIso = new Date().toLocaleDateString("en-CA");
  const chosenYear =
    options?.years.find((year) => String(year.id) === yearId) ?? activeYear;
  const yearQuarters = [...(chosenYear?.quarters ?? [])].sort((a, b) =>
    a.start_date.localeCompare(b.start_date),
  );
  const chosenQuarters =
    quarterPick === null
      ? yearQuarters.filter(
          (quarter) =>
            quarter.start_date <= todayIso && todayIso <= quarter.end_date,
        )
      : yearQuarters.filter((quarter) =>
          quarterPick.includes(String(quarter.id)),
        );
  const firstQuarter = chosenQuarters[0] ?? null;
  const lastQuarter = chosenQuarters[chosenQuarters.length - 1] ?? null;
  /*
   * Quarters are a run, not a scatter: an assessment covers the dates from
   * its first quarter to its last. Choosing one beyond the run stretches it;
   * taking off an end shortens it.
   */
  const toggleQuarter = (id: string) => {
    const ids = yearQuarters.map((quarter) => String(quarter.id));
    const at = ids.indexOf(id);
    const picked = chosenQuarters.map((quarter) =>
      ids.indexOf(String(quarter.id)),
    );
    const low = Math.min(...picked);
    const high = Math.max(...picked);
    let next: number[];
    if (picked.length === 0) next = [at];
    else if (picked.includes(at)) {
      next =
        at === low
          ? picked.filter((index) => index !== low)
          : at === high
            ? picked.filter((index) => index !== high)
            : [at];
    } else {
      const from = Math.min(low, at);
      const to = Math.max(high, at);
      next = Array.from({ length: to - from + 1 }, (_, k) => from + k);
    }
    setQuarterPick(next.map((index) => ids[index]!));
  };
  const yearItems = (options?.years ?? []).map((year) => ({
    value: String(year.id),
    label: year.name,
  }));

  /* Who the form is for goes back to one student, nobody chosen. */
  const resetWho = () => {
    setWho("one");
    setKidId("");
    setRoomId("");
    setPickedKids([]);
    setStudentSearch("");
  };
  const targetKids =
    who === "one" ? (kidId ? [Number(kidId)] : []) : pickedKids;
  const togglePicked = (id: number) =>
    setPickedKids((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
  const nameOf = (id: number) =>
    options?.students.find((student) => student.id === id)?.name ?? "A student";

  const [create, saving] = useOnce(async () => {
    const found: Record<string, string> = {};
    if (targetKids.length === 0)
      found.student =
        who === "class"
          ? "Choose a class with students in it."
          : who === "many"
            ? "Pick at least one student."
            : "Choose the student.";
    if (!title.trim()) found.title = "Name this assessment.";
    if (chosen.length === 0) found.goals = "Pick at least one goal.";

    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const shared = {
      title: title.trim(),
      ...(chosenYear ? { year_id: chosenYear.id } : {}),
      // `null` is "the whole year", said out loud so no quarter is guessed.
      quarter_ids: chosenQuarters.map((quarter) => quarter.id),
      /* In the order chosen: the sheet lists them as they were created. */
      goals: chosen.map((id) => ({
        template_id: id,
        ...(goalDue[id] || dueDate ? { due_date: goalDue[id] || dueDate } : {}),
      })),
    };

    if (who === "one") {
      const result = await createAssessmentAction({
        ...shared,
        kid_id: targetKids[0]!,
      });
      if (!result.ok) return toast.error(result.error);
      toast.success("Assessment created");
    } else {
      const result = await createAssessmentsAction({
        ...shared,
        kid_ids: targetKids,
      });
      if (!result.ok) return toast.error(result.error);
      if (result.created > 0) {
        toast.success(
          result.created === 1
            ? "1 assessment created"
            : `${result.created} assessments created`,
        );
      }
      if (result.failed.length > 0) {
        /* The ones that were not written stay chosen, so they can be fixed
           and sent again without redoing the rest. */
        toast.error(
          `Not created for ${result.failed
            .map((row) => `${nameOf(row.kid_id)} (${row.error})`)
            .join("; ")}`,
        );
        setWho("many");
        setPickedKids(result.failed.map((row) => row.kid_id));
        void load();
        return;
      }
    }

    setOpen(false);
    resetWho();
    setTitle("");
    setChosen([]);
    setGoalDue({});
    setDueDate("");
    setYearId("");
    setQuarterPick(null);
    void load();
  });

  /*
   * An assessment is a term's worth of a child's goals; it is not something to
   * lose to a stray click, so it is asked for by name first.
   */
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [isRemoving, startRemoving] = useTransition();

  const remove = () => {
    const assessment = detail;
    if (!assessment) return;
    startRemoving(async () => {
      const result = await deleteAssessmentAction(assessment.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Assessment removed");
      setConfirmRemove(false);
      setDetail(null);
      void load();
    });
  };

  /*
   * A copy of an assessment for another child.
   *
   * The form opens filled in from it — title, year, quarter, due date and its
   * goals — with the student left empty, since the point is to give the same
   * goals to somebody else. The fixed goal (IXL) is not among the choices; it
   * is added to every assessment on its own.
   */
  const fillFrom = (source: GoalGroupDetail) => {
    const year = options?.years.find((y) =>
      source.quarter_id
        ? y.quarters.some((q) => q.id === source.quarter_id)
        : y.name === source.year_name,
    );
    const offered = new Set(templates.map((t) => t.id));
    setErrors({});
    resetWho();
    setTitle(source.title);
    setYearId(year ? String(year.id) : "");
    /* The quarters it was written for — one, several, or the whole year.
       Older assessments kept only the first; their last is read from the
       latest due date. */
    const yearQuarters = year?.quarters ?? [];
    const first = yearQuarters.find((q) => q.id === source.quarter_id);
    const last =
      yearQuarters.find((q) => q.id === source.end_quarter_id) ?? first;
    setQuarterPick(
      first && last
        ? yearQuarters
            .filter((quarter) =>
              source.end_quarter_id
                ? quarter.start_date >= first.start_date &&
                  quarter.start_date <= last.start_date
                : quarter.end_date >= (source.start_date ?? "") &&
                  quarter.start_date <= (source.due_date ?? quarter.end_date),
            )
            .map((quarter) => String(quarter.id))
        : [],
    );
    setDueDate(source.due_date ?? "");
    /* Same goals, same order, and each one's own due date where it had one
       different from the assessment's. */
    const copied = [
      ...new Set(
        source.goals
          .map((goal) => goal.template_id)
          .filter((id) => offered.has(id)),
      ),
    ];
    setChosen(copied);
    setGoalDue(
      Object.fromEntries(
        source.goals
          .filter(
            (goal) =>
              copied.includes(goal.template_id) &&
              goal.due_date &&
              goal.due_date !== source.due_date,
          )
          .map((goal) => [goal.template_id, goal.due_date!]),
      ),
    );
    setDetail(null);
    setOpen(true);
  };
  const duplicate = (id: number) =>
    void getAssessmentAction(id).then((result) => {
      if ("error" in result) return toast.error(result.error);
      fillFrom(result);
    });

  const openDetail = (id: number) =>
    void getAssessmentAction(id).then((result) => {
      if ("error" in result) return toast.error(result.error);
      setEditing(false);
      setDetail(result);
    });

  /* Changing one: its name and due date, or where it stands. */
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDue, setEditDue] = useState("");
  const [isUpdating, startUpdating] = useTransition();

  const startEdit = () => {
    if (!detail) return;
    setEditTitle(detail.title);
    setEditDue(detail.due_date ?? "");
    setEditing(true);
  };

  const update = (
    input: { title?: string; due_date?: string | null; status?: number },
    done: string,
  ) => {
    const assessment = detail;
    if (!assessment) return;
    startUpdating(async () => {
      const result = await updateAssessmentAction(assessment.id, input);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(done);
      void load();
      void queryClient.invalidateQueries({ queryKey: ["goal-week"] });
      if (input.status !== undefined) {
        // It has left the pile it was opened from.
        setDetail(null);
        return;
      }
      setEditing(false);
      openDetail(assessment.id);
    });
  };

  return (
    <div className="space-y-4">
      {/* Every student, their assessments under them, the goals under
          those — the year at a glance, with each assessment's own actions. */}
      <GoalOverviewView
        headerAction={
          isOffice ? (
            <Button
              onClick={() => {
                // A fresh form — not what a cancelled duplicate left behind.
                setErrors({});
                resetWho();
                setTitle("");
                setChosen([]);
                setGoalDue({});
                setGoalDue({});
                setDueDate("");
                setYearId("");
                setQuarterPick(null);
                setOpen(true);
              }}
            >
              <Plus className="size-4" /> New assessment
            </Button>
          ) : undefined
        }
        onOpenAssessment={openDetail}
        onDuplicate={isOffice ? duplicate : undefined}
      />

      {/* Writing one. The year comes from setup; nobody picks it here. */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[720px] data-[side=right]:sm:max-w-[720px]">
          <DialogHeader>
            <DialogTitle>New assessment</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>For</Label>
                <div className="flex rounded-md border p-0.5">
                  {(
                    [
                      ["one", "One student"],
                      ["class", "A class"],
                      ["many", "Several students"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => {
                        setWho(value);
                        setPickedKids([]);
                        setRoomId("");
                        setStudentSearch("");
                      }}
                      className={cn(
                        "rounded px-3 py-1 text-xs font-medium",
                        who === value
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {who === "one" ? (
                <Select
                  /* The trigger's text comes from `items`; without it the
                     field reads back the id it was given instead of the
                     child's name, exactly as the weekly sheet's filter did. */
                  items={studentItems}
                  value={kidId}
                  onValueChange={(value) => setKidId(value ?? "")}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Choose a student" />
                  </SelectTrigger>
                  <SelectContent>
                    {(options?.students ?? []).map((student) => (
                      <SelectItem key={student.id} value={String(student.id)}>
                        {student.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}

              {who === "class" ? (
                <Select
                  items={(options?.rooms ?? []).map((room) => ({
                    value: String(room.id),
                    label: `${room.name} (${room.kid_ids.length})`,
                  }))}
                  value={roomId}
                  onValueChange={(value) => {
                    const id = value ?? "";
                    setRoomId(id);
                    // Everyone in the class, to start with; any can be left out.
                    setPickedKids(
                      options?.rooms.find((room) => String(room.id) === id)
                        ?.kid_ids ?? [],
                    );
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Choose a class" />
                  </SelectTrigger>
                  <SelectContent>
                    {(options?.rooms ?? []).length === 0 ? (
                      <div className="px-2 py-1.5 text-xs text-muted-foreground">
                        No class has students in it yet.
                      </div>
                    ) : null}
                    {(options?.rooms ?? []).map((room) => (
                      <SelectItem key={room.id} value={String(room.id)}>
                        {room.name} ({room.kid_ids.length})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}

              {(who === "class" && roomId) || who === "many" ? (
                <StudentPicker
                  students={
                    who === "class"
                      ? (options?.students ?? []).filter((student) =>
                          options?.rooms
                            .find((room) => String(room.id) === roomId)
                            ?.kid_ids.includes(student.id),
                        )
                      : (options?.students ?? [])
                  }
                  picked={pickedKids}
                  search={studentSearch}
                  onSearch={setStudentSearch}
                  onToggle={togglePicked}
                  onAll={(ids) => setPickedKids(ids)}
                />
              ) : null}
              <FieldError>{errors.student}</FieldError>
            </div>

            <div className="space-y-1.5">
              <Label>Assessment</Label>
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Assessment title"
                aria-invalid={!!errors.title}
              />
              <FieldError>{errors.title}</FieldError>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Year</Label>
                <Select
                  items={yearItems}
                  value={chosenYear ? String(chosenYear.id) : ""}
                  onValueChange={(value) => {
                    setYearId(value ?? "");
                    setQuarterPick(null);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Choose a year" />
                  </SelectTrigger>
                  <SelectContent>
                    {yearItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Quarters</Label>
                <div className="flex flex-wrap gap-1">
                  {yearQuarters.map((quarter) => {
                    const on = chosenQuarters.some((q) => q.id === quarter.id);
                    return (
                      <button
                        key={quarter.id}
                        type="button"
                        onClick={() => toggleQuarter(String(quarter.id))}
                        aria-pressed={on}
                        title={`${quarter.start_date} → ${quarter.end_date}`}
                        className={`h-8 rounded-md border px-2 text-xs font-medium ${
                          on
                            ? "border-primary bg-primary text-primary-foreground"
                            : "hover:bg-muted"
                        }`}
                      >
                        {quarter.name.replace(/^Quarter\s*/i, "Q")}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setQuarterPick([])}
                    aria-pressed={chosenQuarters.length === 0}
                    className={`h-8 rounded-md border px-2 text-xs font-medium ${
                      chosenQuarters.length === 0
                        ? "border-primary bg-primary text-primary-foreground"
                        : "hover:bg-muted"
                    }`}
                  >
                    Whole year
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Due date</Label>
                <Input
                  type="date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                />
              </div>
              <p className="col-span-3 text-xs text-muted-foreground">
                {firstQuarter && lastQuarter
                  ? `The goals run ${firstQuarter.start_date} → ${lastQuarter.end_date}${
                      chosenQuarters.length > 1
                        ? ` (${firstQuarter.name} – ${lastQuarter.name})`
                        : `, ${firstQuarter.name}'s dates`
                    }.`
                  : "The goals run the whole school year."}{" "}
                Today&apos;s quarter is picked for you; choose more for a longer
                assessment. Leave the due date empty to use the end of{" "}
                {lastQuarter?.name ?? chosenYear?.name ?? "the school year"}.
              </p>
            </div>

            {/* The goals, chosen in their own window: all of them on one
                side, this assessment's on the other, in order, with dates. */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Goals</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPickerOpen(true)}
                  disabled={templates.length === 0}
                >
                  {chosen.length > 0 ? "Change goals" : "Choose goals"}
                </Button>
              </div>
              <FieldError>{errors.goals}</FieldError>
              {templates.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No goals have been set up yet.
                </p>
              ) : chosen.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className="w-full rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground hover:bg-muted/40"
                >
                  No goals yet. Choose the goals for this assessment.
                </button>
              ) : (
                <ol className="max-h-64 divide-y overflow-y-auto rounded-md border">
                  {chosen.map((id, index) => (
                    <li
                      key={id}
                      className="flex items-center gap-2 px-3 py-2 text-sm"
                    >
                      <span className="w-5 text-right text-xs text-muted-foreground tabular-nums">
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        {templates.find((t) => t.id === id)?.name ?? "Goal"}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Due{" "}
                        {goalDue[id] ||
                          dueDate ||
                          lastQuarter?.end_date ||
                          "end of year"}
                      </span>
                    </li>
                  ))}
                  <li className="px-3 py-2 text-xs text-muted-foreground">
                    IXL is added last on its own.
                  </li>
                </ol>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={create} disabled={saving}>
              {saving
                ? "Saving…"
                : who !== "one" && targetKids.length > 1
                  ? `Create ${targetKids.length} assessments`
                  : "Create assessment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {pickerOpen ? (
        <GoalPickerDialog
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          goals={templates.map((t) => ({
            id: t.id,
            name: t.name,
            item_count: t.item_count,
          }))}
          chosen={chosen}
          dues={goalDue}
          defaultDue={dueDate || lastQuarter?.end_date || null}
          onDone={(nextChosen, nextDues) => {
            setChosen(nextChosen);
            setGoalDue(nextDues);
          }}
        />
      ) : null}

      {/* What is inside one. */}
      <Dialog
        open={detail !== null}
        onOpenChange={(next) => (next ? null : setDetail(null))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{detail?.title ?? "Assessment"}</DialogTitle>
          </DialogHeader>

          {editing ? (
            <div className="space-y-3 rounded-md border p-3">
              <div className="space-y-1.5">
                <Label>Assessment</Label>
                <Input
                  value={editTitle}
                  onChange={(event) => setEditTitle(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Due date</Label>
                <Input
                  type="date"
                  value={editDue}
                  onChange={(event) => setEditDue(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Every goal in this assessment moves to this date.
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setEditing(false)}
                  disabled={isUpdating}
                >
                  Cancel
                </Button>
                <Button
                  disabled={isUpdating}
                  onClick={() =>
                    update(
                      {
                        title: editTitle,
                        ...(editDue !== (detail?.due_date ?? "")
                          ? { due_date: editDue || null }
                          : {}),
                      },
                      "Assessment updated",
                    )
                  }
                >
                  {isUpdating ? "Saving…" : "Save"}
                </Button>
              </div>
            </div>
          ) : null}

          <p className="text-sm text-muted-foreground">
            {[
              detail?.student_name,
              detail?.quarter_name ?? detail?.year_name,
              detail?.due_date ? `due ${detail.due_date}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>

          <div className="space-y-2">
            {(detail?.goals ?? []).map((goal) => (
              <div key={goal.id} className="rounded-md border p-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold">{goal.template_name}</p>
                  <div className="flex shrink-0 items-center gap-2">
                    {goal.progress.score_pct == null ? null : (
                      <Badge variant="secondary">
                        {goal.progress.score_pct}%
                      </Badge>
                    )}
                  </div>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {goal.statement}
                </p>
              </div>
            ))}
          </div>

          {canEdit && detail ? (
            <DialogFooter className="flex-wrap gap-2">
              {detail.status === GOAL_STATUS.ACTIVE ? (
                <>
                  <Button
                    variant="outline"
                    onClick={startEdit}
                    disabled={isUpdating || editing}
                  >
                    <Pencil className="mr-1 size-4" /> Edit
                  </Button>
                  <Button
                    variant="outline"
                    disabled={isUpdating}
                    onClick={() =>
                      update(
                        { status: GOAL_STATUS.COMPLETED },
                        "Assessment completed",
                      )
                    }
                  >
                    <CheckCircle2 className="mr-1 size-4" /> Complete
                  </Button>
                  {isOffice ? (
                    <Button
                      variant="outline"
                      disabled={isUpdating}
                      onClick={() =>
                        update(
                          { status: GOAL_STATUS.STOPPED },
                          "Assessment deactivated",
                        )
                      }
                    >
                      <Pause className="mr-1 size-4" /> Deactivate
                    </Button>
                  ) : null}
                </>
              ) : isOffice ? (
                <Button
                  variant="outline"
                  disabled={isUpdating}
                  onClick={() =>
                    update(
                      { status: GOAL_STATUS.ACTIVE },
                      "Assessment is being worked on again",
                    )
                  }
                >
                  <Play className="mr-1 size-4" /> Make active again
                </Button>
              ) : null}
              {isOffice ? (
                <Button
                  variant="destructive"
                  onClick={() => setConfirmRemove(true)}
                >
                  <Trash2 className="mr-1 size-4" /> Remove assessment
                </Button>
              ) : null}
            </DialogFooter>
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={`Remove ${detail?.title ?? "this assessment"}?`}
        description="Its goals and every day recorded against them are removed with it. They no longer show on the weekly sheet, the overview or any report."
        confirmLabel="Remove"
        destructive
        loading={isRemoving}
        onConfirm={remove}
        className="z-[60]"
        overlayClassName="z-[59]"
      />
    </div>
  );
}

/**
 * A ticked list of students, searchable, scrolling inside itself.
 *
 * Used for a class (everyone ticked to start, any left out) and for picking a
 * few by hand.
 */
function StudentPicker({
  students,
  picked,
  search,
  onSearch,
  onToggle,
  onAll,
}: {
  students: { id: number; name: string }[];
  picked: number[];
  search: string;
  onSearch: (value: string) => void;
  onToggle: (id: number) => void;
  onAll: (ids: number[]) => void;
}) {
  const term = search.trim().toLowerCase();
  const visible = students.filter((student) =>
    student.name.toLowerCase().includes(term),
  );
  const allIds = students.map((student) => student.id);
  const everyone =
    allIds.length > 0 && allIds.every((id) => picked.includes(id));

  return (
    <div className="space-y-2 rounded-md border p-2">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder="Search students"
            className="pl-8"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onAll(everyone ? [] : allIds)}
        >
          {everyone ? "Clear all" : "Select all"}
        </Button>
      </div>
      <p className="px-1 text-xs text-muted-foreground">
        {picked.length} of {students.length} selected
      </p>
      <div className="max-h-48 space-y-0.5 overflow-y-auto">
        {visible.length === 0 ? (
          <p className="px-1 py-2 text-sm text-muted-foreground">
            No student matches.
          </p>
        ) : (
          visible.map((student) => (
            <label
              key={student.id}
              className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-muted"
            >
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                checked={picked.includes(student.id)}
                onChange={() => onToggle(student.id)}
              />
              {student.name}
            </label>
          ))
        )}
      </div>
    </div>
  );
}
