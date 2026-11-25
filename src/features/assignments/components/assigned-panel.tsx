"use client";

/**
 * Who is assigned, on a student's record or a member of staff's.
 *
 * The same list from either end: the staff a child has beside their room, or
 * the children a member of staff has by name. It is what a role's "Students
 * assigned to them" reaches. Only the School Admin sees and changes it, and
 * the whole list is saved at once.
 */
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";
import { MemberPicker } from "@/features/rooms/components/member-picker";

import {
  kidStaffAction,
  setKidStaffAction,
  setStaffKidsAction,
  staffKidsAction,
} from "../actions";

type Person = { id: number; name: string | null; href: string; note?: string };
type Choice = { id: number; name: string | null };

/** What each end of the list is called, and where its people open. */
const SIDES = {
  student: {
    title: "Assigned staff",
    picker: "Staff",
    hint: "Who works with this student beside their class — a therapist, say. A role set to “Students assigned to them” reaches only the students given here.",
    empty: "No staff assigned to this student.",
  },
  staff: {
    title: "Assigned students",
    picker: "Students",
    hint: "The students this member of staff works with by name. A role set to “Students assigned to them” reaches only these.",
    empty: "No students assigned to this member of staff.",
  },
} as const;

export function AssignedPanel({
  side,
  id,
}: {
  /** Whose record this is: a student's (`id` is the kid) or staff's (`teachers.id`). */
  side: keyof typeof SIDES;
  id: number;
}) {
  const words = SIDES[side];
  const [people, setPeople] = useState<Person[] | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [chosen, setChosen] = useState<number[]>([]);
  const [isSaving, startSave] = useTransition();

  useEffect(() => {
    let alive = true;
    const load =
      side === "student"
        ? kidStaffAction(id).then((res) =>
            res.ok
              ? {
                  choices: res.data.choices,
                  people: res.data.assigned.map((s) => ({
                    id: s.teacher_id,
                    name: s.name,
                    note: s.designation ?? undefined,
                    href: ROUTES.schoolAdmin.staffDetail(s.teacher_id),
                  })),
                }
              : res.error,
          )
        : staffKidsAction(id).then((res) =>
            res.ok
              ? {
                  choices: res.data.choices,
                  people: res.data.assigned.map((k) => ({
                    id: k.id,
                    name: k.name,
                    note: k.status === 0 ? "Inactive" : undefined,
                    href: ROUTES.schoolAdmin.studentDetail(k.id),
                  })),
                }
              : res.error,
          );
    void load.then((result) => {
      if (!alive) return;
      if (typeof result === "string") setError(result);
      else {
        setPeople(result.people);
        setChoices(result.choices);
      }
    });
    return () => {
      alive = false;
    };
  }, [side, id]);

  const open = () => {
    setChosen((people ?? []).map((p) => p.id));
    setEditing(true);
  };

  const save = () =>
    startSave(async () => {
      if (side === "student") {
        const res = await setKidStaffAction(id, { teacher_ids: chosen });
        if (!res.ok) return void toast.error(res.error);
        setPeople(
          res.data.map((s) => ({
            id: s.teacher_id,
            name: s.name,
            note: s.designation ?? undefined,
            href: ROUTES.schoolAdmin.staffDetail(s.teacher_id),
          })),
        );
      } else {
        const res = await setStaffKidsAction(id, { kid_ids: chosen });
        if (!res.ok) return void toast.error(res.error);
        setPeople(
          res.data.map((k) => ({
            id: k.id,
            name: k.name,
            note: k.status === 0 ? "Inactive" : undefined,
            href: ROUTES.schoolAdmin.studentDetail(k.id),
          })),
        );
      }
      toast.success(`${words.title} saved.`);
      setEditing(false);
    });

  if (error) {
    return <p className="text-sm text-muted-foreground">{error}</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[12px] text-muted-foreground">{words.hint}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={open}
          disabled={people === null}
        >
          <Pencil className="size-3.5" />
          Edit
        </Button>
      </div>

      {people === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : people.length === 0 ? (
        <EmptyState title={words.empty} />
      ) : (
        <ul className="divide-y divide-border rounded-control border border-border">
          {people.map((person) => (
            <li key={person.id}>
              <Link
                href={person.href}
                className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm hover:bg-muted/50"
              >
                <span className="font-medium">{person.name ?? "—"}</span>
                {person.note ? (
                  <span className="text-[12px] text-muted-foreground">
                    {person.note}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={editing}
        onOpenChange={(next) => !isSaving && setEditing(next)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{words.title}</DialogTitle>
          </DialogHeader>
          <MemberPicker
            label={words.picker}
            hint={words.hint}
            everyone={choices}
            chosen={chosen}
            onChange={setChosen}
            isLoading={false}
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setEditing(false)}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button onClick={save} disabled={isSaving}>
              {isSaving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
