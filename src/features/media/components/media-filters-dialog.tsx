"use client";

/**
 * The office's filters for the wall.
 *
 * Only they get these: a teacher's wall is already their own rooms and a
 * parent's is already their own children, so narrowing by room or by uploader
 * would only be a way of asking for something the server will not give.
 *
 * The choices are held as a draft until Apply, so a half-made selection does
 * not refetch the wall on every click.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormSelect } from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  mediaFilterStudentOptionsAction,
  mediaRoomOptionsAction,
  mediaUploadersAction,
} from "../actions";

/** What the office can narrow the wall to. Nulls mean "not narrowed". */
export interface WallFilters {
  roomId: number | null;
  kidId: number | null;
  uploaderId: number | null;
  /** `YYYY-MM-DD`, both ends included. */
  from: string;
  to: string;
}

export const EMPTY_WALL_FILTERS: WallFilters = {
  roomId: null,
  kidId: null,
  uploaderId: null,
  from: "",
  to: "",
};

export function hasWallFilters(filters: WallFilters): boolean {
  return (
    filters.roomId != null ||
    filters.kidId != null ||
    filters.uploaderId != null ||
    Boolean(filters.from) ||
    Boolean(filters.to)
  );
}

export function MediaFiltersDialog({
  open,
  onOpenChange,
  filters,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: WallFilters;
  onApply: (filters: WallFilters) => void;
}) {
  const [draft, setDraft] = useState<WallFilters>(filters);

  /* Each list is fetched once the drawer is open, and no sooner. */
  const rooms = useQuery({
    queryKey: ["media", "room-options"],
    queryFn: mediaRoomOptionsAction,
    enabled: open,
  });
  /*
   * Children who have left are in here, and keyed apart from the composer's
   * list on purpose: that one is active children only, and one cache key
   * holding both answers would serve whichever ran first to the other.
   */
  const students = useQuery({
    queryKey: ["media", "filter-student-options"],
    queryFn: mediaFilterStudentOptionsAction,
    enabled: open,
  });
  const uploaders = useQuery({
    queryKey: ["media", "uploaders"],
    queryFn: mediaUploadersAction,
    enabled: open,
  });

  const numberOrNull = (value: string) =>
    value && Number(value) > 0 ? Number(value) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Filter posts</DialogTitle>
          <DialogDescription>
            Narrow the wall by room, child, who posted, or when.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Field label="Room" htmlFor="media-room">
            <FormSelect
              id="media-room"
              value={draft.roomId ? String(draft.roomId) : ""}
              onChange={(value) =>
                setDraft({ ...draft, roomId: numberOrNull(value) })
              }
              placeholder="Every room"
              options={[
                { value: "", label: "Every room" },
                ...(rooms.data ?? []),
              ]}
            />
          </Field>

          <Field label="Child" htmlFor="media-child">
            <FormSelect
              id="media-child"
              value={draft.kidId ? String(draft.kidId) : ""}
              onChange={(value) =>
                setDraft({ ...draft, kidId: numberOrNull(value) })
              }
              placeholder="Every child"
              options={[
                { value: "", label: "Every child" },
                ...(students.data ?? []),
              ]}
            />
          </Field>

          <Field label="Posted by" htmlFor="media-uploader">
            <FormSelect
              id="media-uploader"
              value={draft.uploaderId ? String(draft.uploaderId) : ""}
              onChange={(value) =>
                setDraft({ ...draft, uploaderId: numberOrNull(value) })
              }
              placeholder="Anyone"
              options={[
                { value: "", label: "Anyone" },
                ...(uploaders.data ?? []).map((person) => ({
                  value: String(person.id),
                  label: person.name,
                })),
              ]}
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="media-from">From</Label>
              <Input
                id="media-from"
                type="date"
                value={draft.from}
                onChange={(event) =>
                  setDraft({ ...draft, from: event.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="media-to">To</Label>
              <Input
                id="media-to"
                type="date"
                value={draft.to}
                onChange={(event) =>
                  setDraft({ ...draft, to: event.target.value })
                }
              />
            </div>
          </div>
        </div>

        <DialogFooter>
          {/* Reset shows every post again at once — no second click. */}
          <Button
            variant="outline"
            onClick={() => {
              setDraft(EMPTY_WALL_FILTERS);
              onApply(EMPTY_WALL_FILTERS);
              onOpenChange(false);
            }}
          >
            Reset
          </Button>
          <Button
            onClick={() => {
              onApply(draft);
              onOpenChange(false);
            }}
          >
            Show posts
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A label above a control — the drawer's own little form row. */
function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}
