"use client";

/**
 * One room, as the app shows it.
 *
 * Three facts held by a hairline, then who is in it — students and staff as
 * chips, because a room's membership is set on the person's own record and
 * this is a list to read rather than a table to work. Under them, the two
 * things that can be done here: the room's own assignment log, and switching
 * the room off (or back on again).
 */
import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClockFading, GraduationCap, UserRound } from "lucide-react";
import { toast } from "sonner";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { getInitials } from "@/lib/format";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/shared/ui";

import { activateRoomAction, deactivateRoomAction } from "../actions";
import type { RoomDetail, RoomMember } from "../types";

/** One fact: the name on the left, the answer on the right. */
function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-border py-3 first:border-t-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-right text-[14px] font-semibold">{value}</dd>
    </div>
  );
}

/** Who is in the room — chips, and a line saying where it is set from. */
function Members({
  title,
  hint,
  icon,
  people,
  hrefFor,
}: {
  title: string;
  hint: string;
  icon: ReactNode;
  people: RoomMember[];
  hrefFor: (id: number) => string;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
          {icon}
          {title} · {people.length}
        </p>
      </div>

      {people.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nobody assigned. {hint}</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {people.map((person) => (
              <Link
                key={person.id}
                href={hrefFor(person.id)}
                className="flex items-center gap-2 rounded-chip border border-border px-2.5 py-1.5 transition-colors hover:bg-muted"
              >
                <Avatar className="size-6">
                  <AvatarFallback className="text-[12px]">
                    {getInitials(person.name)}
                  </AvatarFallback>
                </Avatar>
                <span className="text-xs font-bold">
                  {person.name ?? "Unnamed"}
                </span>
                {person.is_head ? (
                  <span className="text-[12px] font-bold text-primary">
                    HEAD
                  </span>
                ) : null}
              </Link>
            ))}
          </div>
          <p className="text-[12px] text-muted-foreground">{hint}</p>
        </>
      )}
    </section>
  );
}

export function RoomDetailView({ room }: { room: RoomDetail }) {
  const router = useRouter();
  const { user } = useAuth();
  /* Deactivating and activating a room is Admin on Rooms for a written role. */
  const canRemove = useCan("rooms", "admin") ?? user?.role !== ROLE.TEACHER;
  const [asking, setAsking] = useState(false);
  const [isPending, start] = useTransition();

  const onToggle = () => {
    start(async () => {
      const res = room.is_active
        ? await deactivateRoomAction(room.id)
        : await activateRoomAction(room.id);
      if (res.ok) {
        toast.success(room.is_active ? "Room deactivated." : "Room activated.");
        setAsking(false);
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  };

  return (
    <div className="space-y-4">
      <dl className="rounded-control border border-border px-4">
        <Fact label="Room type" value={room.room_type_label ?? "—"} />
        <Fact label="Capacity" value={room.capacity || "Not set"} />
        <Fact label="Age range" value={room.age_range || "Not set"} />
      </dl>

      <Members
        title="Students"
        hint="The children in this room. Edit the room to change who is in it."
        icon={<GraduationCap className="size-3.5" />}
        people={room.students}
        hrefFor={(id) => ROUTES.schoolAdmin.studentDetail(id)}
      />

      <Members
        title="Staff"
        hint="Who teaches in this room. Edit the room to change who is in it."
        icon={<UserRound className="size-3.5" />}
        people={room.teachers}
        hrefFor={(id) => ROUTES.schoolAdmin.staffDetail(id)}
      />

      {/* The two things that can be done here, read as a pair: the room's own
          log — the History page narrowed to this room — and switching it off.
          Reading is not deciding, so they are not the same colour. */}
      <div className="space-y-2 pt-1">
        <Button
          variant="soft-info"
          className="w-full"
          render={<Link href={ROUTES.schoolAdmin.roomHistoryFor(room.id)} />}
        >
          <ClockFading className="size-4" />
          Assignment history
        </Button>

        {/* Deactivating is reversible, so it is not dressed as a delete — the
            room keeps everything it ever held. */}
        {canRemove ? (
          <Button
            variant={room.is_active ? "soft-danger" : "soft-success"}
            className="w-full"
            disabled={isPending}
            onClick={() => setAsking(true)}
          >
            {room.is_active ? "Deactivate room" : "Activate room"}
          </Button>
        ) : null}
      </div>

      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={
          room.is_active
            ? `Deactivate ${room.name ?? "this room"}?`
            : `Activate ${room.name ?? "this room"}?`
        }
        description={
          room.is_active
            ? "It stops being offered when a child is placed. Everything it holds is kept, and it can be switched back on."
            : "It can be chosen for children again."
        }
        confirmLabel={room.is_active ? "Deactivate" : "Activate"}
        loading={isPending}
        destructive={room.is_active}
        onConfirm={onToggle}
      />
    </div>
  );
}
