"use client";

/**
 * Room create/edit form. Fields mirror the legacy add/edit room modal (CLAUDE.md §4):
 * Room Name, Room Type (Full Time / Part Time radio), Capacity, and Age Range (lower/upper
 * year + month). On create it opens the new room; on edit it stays on the same screen.
 */
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Loader2 } from "lucide-react";
import {
  Controller,
  useForm,
  type FieldPath,
  type UseFormRegister,
} from "react-hook-form";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCloseAfterSave } from "@/shared/ui/route-drawer";
import { useUnsavedWork } from "@/shared/ui/unsaved-work";

import {
  createRoomAction,
  roomMemberOptionsAction,
  setRoomMembersAction,
  updateRoomAction,
} from "../actions";
import { roomFormSchema } from "../schemas";
import type { RoomDetail } from "../types";
import { MemberPicker, type AssignablePerson } from "./member-picker";

interface FormValues {
  name: string;
  room_type: string;
  capacity: string;
  start_year: string;
  start_month: string;
  end_year: string;
  end_month: string;
}

function buildDefaults(initial: RoomDetail | null): FormValues {
  const s = (v: number | null | undefined) => (v != null ? String(v) : "");
  return {
    name: initial?.name ?? "",
    room_type: initial ? String(initial.room_type) : "1",
    capacity: initial?.capacity ?? "",
    start_year: s(initial?.start_year),
    start_month: s(initial?.start_month),
    end_year: s(initial?.end_year),
    end_month: s(initial?.end_month),
  };
}

const ROOM_TYPES = [
  { value: "1", label: "Full Time" },
  { value: "0", label: "Part Time" },
];

/** One end of the age range: years and months, each box labelled. */
function AgeRow({
  label,
  hint,
  yearField,
  monthField,
  register,
}: {
  label: string;
  hint: string;
  yearField: "start_year" | "end_year";
  monthField: "start_month" | "end_month";
  register: UseFormRegister<FormValues>;
}) {
  return (
    <div className="flex items-center gap-2">
      <div className="w-20 shrink-0">
        <span className="block text-[14px] font-bold">{label}</span>
        <span className="block text-[12px] text-muted-foreground">{hint}</span>
      </div>
      <Input
        type="number"
        min={0}
        placeholder="Years"
        {...register(yearField)}
      />
      <span className="text-sm text-muted-foreground">yr</span>
      <Input
        type="number"
        min={0}
        max={11}
        placeholder="Months"
        {...register(monthField)}
      />
      <span className="text-sm text-muted-foreground">mo</span>
    </div>
  );
}

export function RoomForm({
  mode,
  roomId,
  initial = null,
}: {
  mode: "create" | "edit";
  roomId?: number;
  initial?: RoomDetail | null;
}) {
  const router = useRouter();
  const closeAfterSave = useCloseAfterSave();
  const queryClient = useQueryClient();
  const [isPending, startTransition] = useTransition();

  const form = useForm<FormValues>({ defaultValues: buildDefaults(initial) });
  /* The panel this form sits in reads these before it lets Escape or a press
     on the backdrop close it — a half-filled form is not something to throw
     away on a stray keypress, and a save in flight even less so. */
  useUnsavedWork({ isDirty: form.formState.isDirty, isSaving: isPending });

  const nameError = form.formState.errors.name?.message;

  /*
   * Who is in the room, decided where the room itself is.
   *
   * A room is made and filled in one go: adding a room and then hunting for
   * thirty children one record at a time is the thing this replaces. The whole
   * roll is fetched once while the form is open.
   */
  const [roll, setRoll] = useState<{
    students: AssignablePerson[];
    staff: AssignablePerson[];
  }>({ students: [], staff: [] });
  const [rollLoading, setRollLoading] = useState(true);
  const [students, setStudents] = useState<number[]>(
    (initial?.students ?? []).map((person) => person.id),
  );
  const [staff, setStaff] = useState<number[]>(
    (initial?.teachers ?? []).map((person) => person.id),
  );

  useEffect(() => {
    let alive = true;
    void roomMemberOptionsAction()
      .then((all) => {
        if (alive) setRoll(all);
      })
      .finally(() => {
        if (alive) setRollLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const onSubmit = form.handleSubmit((values) => {
    const parsed = roomFormSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        form.setError(issue.path.join(".") as FieldPath<FormValues>, {
          message: issue.message,
        });
      }
      /*
       * Said out loud, wherever the complaint lands.
       *
       * Only the name shows its own message; a complaint about any other box
       * was set on a field that draws nothing, so pressing Save did nothing at
       * all and gave no reason. A refusal has to be visible even when the form
       * has nowhere to put it.
       */
      toast.error(
        parsed.error.issues[0]?.message ?? "Check the form and try again.",
      );
      return;
    }

    startTransition(async () => {
      const res =
        mode === "create"
          ? await createRoomAction(values)
          : await updateRoomAction(roomId as number, values);

      if (res.ok) {
        /* The room and its people are one save: a room created without the
           children that were ticked for it is a half-finished job. */
        const id = mode === "create" ? res.id : (roomId as number);
        const members = id
          ? await setRoomMembersAction({
              room_id: id,
              kid_ids: students,
              teacher_ids: staff,
            })
          : null;
        /*
         * Half a save is not a success.
         *
         * The membership call's answer used to be thrown away: ticking
         * twenty-eight children and three staff could end with an empty room
         * and a green "Room created." The room itself is written by then, so
         * the list is still where to go — but it says which half failed, and
         * that the people have to be saved again.
         */
        if (members && !members.ok) {
          toast.error(
            `${mode === "create" ? "Room created" : "Room updated"}, but its children and staff were not saved: ${members.error}`,
          );
        } else {
          toast.success(mode === "create" ? "Room created." : "Room updated.");
        }
        /* Fire and forget: awaiting every query in the cache holds the
           panel open until the slowest of them answers. */
        void queryClient.invalidateQueries();
        closeAfterSave(ROUTES.schoolAdmin.rooms);
      } else {
        toast.error(res.error);
      }
    });
  });

  return (
    <form
      onSubmit={onSubmit}
      /* Nothing in the form is squeezed; the panel scrolls. */
      className="flex flex-1 flex-col gap-5 [&>*]:shrink-0"
    >
      <div className="space-y-1.5">
        <Label htmlFor="name">
          Room name <span className="text-destructive">*</span>
        </Label>
        <Input
          id="name"
          placeholder="Sunflower room"
          aria-invalid={!!nameError}
          {...form.register("name")}
        />
        {nameError ? (
          <p className="text-xs text-destructive">{nameError}</p>
        ) : null}
      </div>

      {/* Two choices, so they are shown rather than hidden in a menu — the
          app's own pair of buttons, the chosen one tinted. */}
      <div className="space-y-1.5">
        <Label>
          Room type <span className="text-destructive">*</span>
        </Label>
        <Controller
          control={form.control}
          name="room_type"
          render={({ field }) => (
            <div className="flex gap-2">
              {ROOM_TYPES.map((option) => {
                const on = field.value === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => field.onChange(option.value)}
                    aria-pressed={on}
                    className={cn(
                      "flex h-10 flex-1 items-center justify-center gap-1.5 rounded-control border text-[14px] font-bold transition-colors",
                      on
                        ? "border-danger-soft bg-danger-soft text-danger-foreground"
                        : "border-border text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {option.label}
                    {on ? <Check className="size-3.5" /> : null}
                  </button>
                );
              })}
            </div>
          )}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="capacity">Capacity</Label>
        <Input
          id="capacity"
          placeholder="How many children it holds"
          {...form.register("capacity")}
        />
      </div>

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-bold">Age range</h3>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            The youngest and oldest a child can be for this room. Leave empty if
            the room is not grouped by age.
          </p>
        </div>

        {/* Each row says which end it is, and each box carries its own unit —
            four bare boxes told nobody which was which. */}
        <AgeRow
          label="From"
          hint="youngest"
          yearField="start_year"
          monthField="start_month"
          register={form.register}
        />
        <AgeRow
          label="To"
          hint="oldest"
          yearField="end_year"
          monthField="end_month"
          register={form.register}
        />
      </section>

      <MemberPicker
        label="Students"
        hint="The children who sit in this room. A child keeps their room of the other kind — a classroom alongside an after-school room — but ticking somebody in here moves them out of their last room of this kind."
        everyone={roll.students}
        chosen={students}
        onChange={setStudents}
        isLoading={rollLoading}
      />

      <MemberPicker
        label="Staff"
        hint="Who teaches in this room. A member of staff is in one room, so naming somebody here moves them out of their last one."
        everyone={roll.staff}
        chosen={staff}
        onChange={setStaff}
        isLoading={rollLoading}
      />

      <div className="mt-auto flex items-center justify-end gap-2 border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => router.back()}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          {mode === "create" ? "Add Room" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
