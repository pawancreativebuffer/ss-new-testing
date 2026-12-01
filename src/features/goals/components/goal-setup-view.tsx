"use client";

/**
 * Goal setup — the goals the school writes once and hands out many times,
 * and the year the report is read in.
 *
 * A goal here is a definition: what it is called, how the sentence reads and
 * what a teacher records. Nothing about a particular child belongs on it — the
 * child, the target and the dates are settled when an assessment is written.
 */
import { useState, useTransition } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarRange, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  FieldError,
  ServerDataTable,
  useOnce,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  deleteTemplateAction,
  getTemplateAction,
  goalOptionsAction,
  listTemplatesAction,
  saveSchoolYearAction,
  saveTemplateAction,
  setTemplateStatusAction,
} from "../actions";
import { readableTemplate } from "../lib/goal-math";
import {
  GOAL_TYPE,
  INPUT_TYPE,
  type GoalTemplateItem,
  type GoalTemplateListItem,
} from "../types";
import { GoalSheetPreview } from "./goal-sheet-grid";

interface ItemDraft {
  id?: number;
  title: string;
  attempts: string;
  input_type: string;
  extra_fields: GoalTemplateItem["extra_fields"];
}

interface YearDraft {
  id: number | null;
  name: string;
  is_default: boolean;
  quarters: { name: string; start_date: string; end_date: string }[];
}

export function GoalSetupView() {
  /* Writing goals is Write on Goal setup for a written role; the school year
     is Admin. The built-in roles reach this page as the office. */
  const canWrite = useCan("goal_setup", "write") ?? true;
  const canYear = useCan("goal_setup", "admin") ?? true;
  /* Removing a template is Admin on Goal setup for a written role. */
  const canDelete = canYear;
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [yearOpen, setYearOpen] = useState(false);

  const [name, setName] = useState("");
  const [statement, setStatement] = useState("");
  /*
   * The sentence as it was stored, beside the sentence being shown.
   *
   * A goal written before the sentence was plain English still holds its
   * tokens, and the textarea is shown the readable version of it. Saving an
   * untouched field must not quietly turn that reading back into the stored
   * wording, so the original is kept and sent back whenever nobody retyped it.
   */
  const [loadedStatement, setLoadedStatement] = useState<{
    stored: string;
    readable: string;
  } | null>(null);
  const [mastery, setMastery] = useState("80");
  /* Blank or 0: the average decides. A number: that many days in a row. */
  const [masteryDays, setMasteryDays] = useState("");
  const [items, setItems] = useState<ItemDraft[]>([
    {
      title: "",
      attempts: "3",
      input_type: INPUT_TYPE.PROMPT_ATTEMPTS,
      extra_fields: [],
    },
  ]);
  /* Every complaint these two forms have, by the field it belongs to. */
  const [errors, setErrors] = useState<Record<string, string>>({});

  /*
   * The year being edited, and the words for days off.
   *
   * Both start as whatever the school has written down and are only held in
   * state once somebody touches them — a draft that overrides what was read,
   * rather than a copy that has to be kept in step with it.
   */
  const [yearOverride, setYearOverride] = useState<YearDraft | null>(null);
  const [daysOverride, setDaysOverride] = useState<
    { code: string; label: string }[] | null
  >(null);
  const [newDayOff, setNewDayOff] = useState("");

  const list = usePaginatedList<GoalTemplateListItem, Record<string, never>>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["goal-templates", "setup"],
    pageSize: 20,
    initialFilters: {},
    fetcher: async ({ page, search }) => {
      const res = await listTemplatesAction({ page, search });
      return "error" in res
        ? { items: [], page: 1, pageSize: 20, total: 0, totalPages: 1 }
        : res;
    },
  });

  const optionsQuery = useQuery({
    queryKey: ["goal-options"],
    queryFn: goalOptionsAction,
  });

  const years: YearDraft[] =
    optionsQuery.data && !("error" in optionsQuery.data)
      ? optionsQuery.data.years.map((year) => ({
          id: year.id,
          name: year.name,
          is_default: year.is_default,
          quarters: year.quarters.map((quarter) => ({
            name: quarter.name,
            start_date: quarter.start_date,
            end_date: quarter.end_date,
          })),
        }))
      : [];

  const yearDraft =
    yearOverride ?? years.find((year) => year.is_default) ?? years[0] ?? null;
  const setYearDraft = setYearOverride;

  const daysOff =
    daysOverride ??
    (optionsQuery.data && !("error" in optionsQuery.data)
      ? optionsQuery.data.day_statuses
      : []);
  const setDaysOff = (
    update: (
      current: { code: string; label: string }[],
    ) => { code: string; label: string }[],
  ) => setDaysOverride(update(daysOff));

  const load = () =>
    queryClient.invalidateQueries({ queryKey: ["goal-templates"] });
  const loadYear = () => optionsQuery.refetch();

  const openNew = () => {
    setEditing(null);
    setName("");
    setStatement("");
    setLoadedStatement(null);
    setMastery("80");
    setMasteryDays("");
    setItems([
      {
        title: "",
        attempts: "3",
        input_type: INPUT_TYPE.PROMPT_ATTEMPTS,
        extra_fields: [],
      },
    ]);
    setOpen(true);
  };

  const openEdit = async (id: number) => {
    const result = await getTemplateAction(id);
    if ("error" in result) return toast.error(result.error);
    setEditing(id);
    setName(result.name);
    const stored = result.statement_template ?? "";
    const readable = readableTemplate(stored, {
      target: result.target_default,
      unit: result.unit,
    });
    setLoadedStatement({ stored, readable });
    setStatement(readable);
    setMastery(String(result.mastery_threshold));
    setMasteryDays(result.mastery_days ? String(result.mastery_days) : "");
    setItems(
      result.items.map((item) => ({
        id: item.id,
        title: item.title,
        attempts: String(item.attempts),
        input_type: item.input_type,
        extra_fields: item.extra_fields,
      })),
    );
    setOpen(true);
  };

  const [save, saving] = useOnce(async () => {
    const written = items.filter((item) => item.title.trim());
    const found: Record<string, string> = {};
    if (!name.trim()) found.name = "Name the goal.";
    if (written.length === 0)
      found.items = "Write at least one thing to record.";

    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const typed = statement.trim();
    /* Untouched means unchanged: the stored sentence goes back exactly as it
       came, tokens and all, so editing the mastery percentage cannot reword a
       goal nobody meant to reword. */
    const wording =
      loadedStatement && typed === loadedStatement.readable
        ? loadedStatement.stored
        : typed;

    const result = await saveTemplateAction(editing, {
      name: name.trim(),
      goal_type: GOAL_TYPE.PROMPT_SKILL,
      statement_template: wording,
      mastery_threshold: Number(mastery) || 80,
      mastery_days: Math.min(20, Number(masteryDays) || 0),
      items: written.map((item, index) => ({
        ...(item.id ? { id: item.id } : {}),
        title: item.title.trim(),
        input_type: item.input_type,
        attempts: Math.max(1, Number(item.attempts) || 1),
        extra_fields: item.extra_fields,
        sort_order: index,
      })),
    });

    if (!result.ok) return toast.error(result.error);
    toast.success("Goal saved");
    setOpen(false);
    void load();
  });

  const [saveYear, isSavingYear] = useOnce(async () => {
    if (!yearDraft) return;
    const incomplete = yearDraft.quarters.some(
      (quarter) =>
        !quarter.name.trim() || !quarter.start_date || !quarter.end_date,
    );
    const found: Record<string, string> = {};
    if (!yearDraft.name.trim()) found.year = "Name the year.";
    if (incomplete)
      found.quarters = "Every quarter needs a name and both dates.";

    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const result = await saveSchoolYearAction({
      id: yearDraft.id,
      name: yearDraft.name.trim(),
      is_default: yearDraft.is_default,
      quarters: yearDraft.quarters,
      day_statuses: daysOff,
    });
    if (!result.ok) return toast.error(result.error);
    toast.success("School year saved");
    setYearOpen(false);
    void loadYear();
  });

  /* The state is the button's own label, so a second press would ask for the
     opposite of what the first one is still setting. */
  const [toggleStatus, isTogglingStatus] = useOnce(
    async (row: GoalTemplateListItem) => {
      const result = await setTemplateStatusAction(
        row.id,
        row.status === 1 ? 0 : 1,
      );
      if (!result.ok) return toast.error(result.error);
      void load();
    },
  );

  /*
   * Nothing goes without being asked first.
   *
   * A bin beside a row deleted it on the click — the school's goal wording,
   * gone with no way back. Every delete in the portal asks the same way: what
   * it is, what goes with it, and then the red button.
   */
  const [toRemove, setToRemove] = useState<{ id: number; name: string } | null>(
    null,
  );
  const [isRemoving, startRemoving] = useTransition();

  const confirmRemove = () => {
    const row = toRemove;
    if (!row) return;
    startRemoving(async () => {
      const result = await deleteTemplateAction(row.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Goal removed");
      setToRemove(null);
      void load();
    });
  };

  const columns: DataColumn<GoalTemplateListItem>[] = [
    {
      id: "name",
      header: "Goal",
      cell: (row) => (
        <button
          type="button"
          className="text-left font-medium hover:underline"
          onClick={() => void openEdit(row.id)}
        >
          {row.name}
        </button>
      ),
    },
    {
      id: "items",
      header: "Items",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (row) => row.item_count,
    },
    {
      id: "mastery",
      header: "Mastered at",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (row) =>
        row.mastery_days
          ? `${row.mastery_threshold}% × ${row.mastery_days} days`
          : `${row.mastery_threshold}%`,
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        /* The app puts the state itself on the button — pressing it is how a
           goal stops being offered. */
        <Button
          variant={row.status === 1 ? "soft-success" : "soft-danger"}
          size="sm"
          onClick={() => toggleStatus(row)}
          disabled={isTogglingStatus}
        >
          {row.status === 1 ? "Active" : "Inactive"}
        </Button>
      ),
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (row) =>
        canWrite ? (
          <div className="flex items-center justify-end gap-1">
            <Button
              variant="soft-success"
              size="icon"
              className="size-8 rounded-chip"
              title="Edit"
              aria-label={`Edit ${row.name}`}
              onClick={() => void openEdit(row.id)}
            >
              <Pencil className="size-4" />
            </Button>
            {canDelete ? (
              <Button
                variant="soft-danger"
                size="icon"
                className="size-8 rounded-chip"
                title="Remove"
                aria-label={`Remove ${row.name}`}
                onClick={() => setToRemove(row)}
              >
                <Trash2 className="size-4" />
              </Button>
            ) : null}
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(row) => row.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No goals yet. Write one and it can be given to any student."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search goals…"
        /* The year's quarters live with the goals: a goal is written for a
           year, and the report reads that year in quarters. */
        headerActions={
          <>
            {canYear ? (
              <Button variant="outline" onClick={() => setYearOpen(true)}>
                <CalendarRange className="size-4" /> School years
              </Button>
            ) : null}
            {canWrite ? (
              <Button onClick={openNew}>
                <Plus className="size-4" /> New goal
              </Button>
            ) : null}
          </>
        }
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
      />

      {/* Writing a goal. */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit goal" : "New goal"}</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Goal name</Label>
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Identify & match dollar bills"
                aria-invalid={!!errors.name}
              />
              <FieldError>{errors.name}</FieldError>
            </div>

            <div className="space-y-1.5">
              <Label>Sentence</Label>
              <Textarea
                value={statement}
                onChange={(event) => setStatement(event.target.value)}
                rows={3}
                placeholder="will identify and match dollar bills"
              />
              {/*
                Written plainly now.

                It used to be assembled from tokens — {"{student}"}, {"{unit}"},
                {"{due}"} — which asked whoever wrote a goal to arrange the
                sentence as well as write it, and left braces on screen whenever
                one of them had nothing to fill it. The child's name goes at the
                front and the date at the back wherever a goal is read, so only
                the middle is typed here.
              */}
              <p className="text-xs text-muted-foreground">
                The child&apos;s name is put at the front and the due date at
                the end when the goal is given to them.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Mastered at (%)</Label>
                <Input
                  inputMode="numeric"
                  value={mastery}
                  onChange={(event) =>
                    setMastery(event.target.value.replace(/\D/g, ""))
                  }
                />
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label>Days in a row at that level</Label>
                <Input
                  inputMode="numeric"
                  placeholder="Leave blank to use the average"
                  value={masteryDays}
                  onChange={(event) =>
                    setMasteryDays(
                      event.target.value.replace(/\D/g, "").slice(0, 2),
                    )
                  }
                />
              </div>
            </div>
            <p className="-mt-2 text-xs text-muted-foreground">
              {Number(masteryDays) > 0
                ? `Mastered when the latest ${Number(masteryDays)} recorded days are each at ${mastery || 80}% or more.`
                : `Mastered when the average reaches ${mastery || 80}%.`}
            </p>

            <div className="space-y-2">
              <Label>What staff record</Label>
              <FieldError>{errors.items}</FieldError>
              {items.map((item, index) => (
                <div key={index} className="flex items-end gap-2">
                  <div className="flex-1 space-y-1.5">
                    <Label className="text-xs">Title</Label>
                    <Input
                      value={item.title}
                      onChange={(event) =>
                        setItems((current) =>
                          current.map((row, position) =>
                            position === index
                              ? { ...row, title: event.target.value }
                              : row,
                          ),
                        )
                      }
                      placeholder="$1 & $5"
                    />
                  </div>
                  <div className="w-24 space-y-1.5">
                    <Label className="text-xs">Attempts</Label>
                    <Input
                      inputMode="numeric"
                      value={item.attempts}
                      onChange={(event) =>
                        setItems((current) =>
                          current.map((row, position) =>
                            position === index
                              ? {
                                  ...row,
                                  attempts: event.target.value.replace(
                                    /\D/g,
                                    "",
                                  ),
                                }
                              : row,
                          ),
                        )
                      }
                    />
                  </div>
                  {items.length > 1 ? (
                    <Button
                      variant="soft-danger"
                      size="icon"
                      aria-label={`Remove item ${index + 1}`}
                      onClick={() =>
                        setItems((current) =>
                          current.filter((_, position) => position !== index),
                        )
                      }
                    >
                      <Trash2 className="size-4 rounded-chip" />
                    </Button>
                  ) : null}
                </div>
              ))}

              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setItems((current) => [
                    ...current,
                    {
                      title: "",
                      attempts: "3",
                      input_type: INPUT_TYPE.PROMPT_ATTEMPTS,
                      extra_fields: [],
                    },
                  ])
                }
              >
                <Plus className="mr-1 size-4" /> Add item
              </Button>
            </div>

            <GoalSheetPreview
              name={name}
              items={items.map((item) => ({
                title: item.title,
                extra: item.extra_fields.map((field) => field.label),
              }))}
            />
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save goal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* The school year, and the words for a day with no work on it. */}
      <Dialog open={yearOpen} onOpenChange={setYearOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>School years</DialogTitle>
          </DialogHeader>

          <p className="text-sm text-muted-foreground">
            Each year keeps its own quarters. Next year is added beside this
            one, so reports already written go on reading the dates they were
            written under.
          </p>

          <div className="flex flex-wrap gap-1.5">
            {years.map((year) => (
              <Button
                key={year.id ?? year.name}
                variant={yearDraft?.id === year.id ? "default" : "outline"}
                size="sm"
                onClick={() => setYearDraft(year)}
              >
                {year.name}
                {year.is_default ? " · now" : ""}
              </Button>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setYearDraft({
                  id: null,
                  name: "",
                  is_default: false,
                  quarters: [1, 2, 3, 4].map((number) => ({
                    name: `Quarter ${number}`,
                    start_date: "",
                    end_date: "",
                  })),
                })
              }
            >
              <Plus className="mr-1 size-4" /> New year
            </Button>
          </div>

          {yearDraft ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label>Year</Label>
                <Input
                  value={yearDraft.name}
                  onChange={(event) =>
                    setYearDraft({ ...yearDraft, name: event.target.value })
                  }
                  placeholder="2026–27"
                  aria-invalid={!!errors.year}
                />
                <FieldError>{errors.year}</FieldError>
                <FieldError>{errors.quarters}</FieldError>
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={yearDraft.is_default}
                  onChange={(event) =>
                    setYearDraft({
                      ...yearDraft,
                      is_default: event.target.checked,
                    })
                  }
                />
                This is the year being taught now
              </label>

              {yearDraft.quarters.map((quarter, index) => (
                <div key={index} className="grid grid-cols-3 gap-2">
                  <Input
                    value={quarter.name}
                    onChange={(event) =>
                      setYearDraft({
                        ...yearDraft,
                        quarters: yearDraft.quarters.map((row, position) =>
                          position === index
                            ? { ...row, name: event.target.value }
                            : row,
                        ),
                      })
                    }
                  />
                  <Input
                    type="date"
                    value={quarter.start_date}
                    onChange={(event) =>
                      setYearDraft({
                        ...yearDraft,
                        quarters: yearDraft.quarters.map((row, position) =>
                          position === index
                            ? { ...row, start_date: event.target.value }
                            : row,
                        ),
                      })
                    }
                  />
                  <Input
                    type="date"
                    value={quarter.end_date}
                    onChange={(event) =>
                      setYearDraft({
                        ...yearDraft,
                        quarters: yearDraft.quarters.map((row, position) =>
                          position === index
                            ? { ...row, end_date: event.target.value }
                            : row,
                        ),
                      })
                    }
                  />
                </div>
              ))}

              <div className="space-y-2">
                <Label>Days off</Label>
                <p className="text-xs text-muted-foreground">
                  Printed on the report in place of a score, and left out of
                  every average.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {daysOff.map((day) => (
                    <Button
                      key={day.code}
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        setDaysOff((current) =>
                          current.filter((row) => row.code !== day.code),
                        )
                      }
                    >
                      {day.label} ✕
                    </Button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Input
                    value={newDayOff}
                    onChange={(event) => setNewDayOff(event.target.value)}
                    placeholder="SPRING BREAK"
                  />
                  <Button
                    variant="outline"
                    onClick={() => {
                      const label = newDayOff.trim();
                      const code = label
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, "_")
                        .replace(/^_+|_+$/g, "")
                        .slice(0, 32);
                      if (!code) return;
                      setDaysOff((current) =>
                        current.some((row) => row.code === code)
                          ? current
                          : [...current, { code, label }],
                      );
                      setNewDayOff("");
                    }}
                  >
                    Add
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          <DialogFooter>
            <Button variant="outline" onClick={() => setYearOpen(false)}>
              Cancel
            </Button>
            <Button onClick={saveYear} disabled={isSavingYear}>
              {isSavingYear ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toRemove !== null}
        onOpenChange={(open) => {
          if (!open) setToRemove(null);
        }}
        title={`Remove ${toRemove?.name ?? "this goal"}?`}
        description="Only a goal no student has been given can be removed. One already in use can be deactivated instead, which keeps every record that uses it."
        confirmLabel="Remove"
        destructive
        loading={isRemoving}
        onConfirm={confirmRemove}
      />
    </div>
  );
}
