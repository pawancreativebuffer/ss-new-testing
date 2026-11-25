import type { ReactNode } from "react";
import { DoorOpen } from "lucide-react";

import { DISEASE_TYPE } from "@/config/constants";
import { formatDate, formatPhone, getInitials } from "@/lib/format";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { EmptyState } from "@/shared/ui";

import type { ProfileDetail } from "../types";

/**
 * A member of staff's own file — the app's "Profile", page for page.
 *
 * The face, then Account, Employment, Personal and Address, then the rooms
 * they teach in as rows of their own. Nothing here can be changed: Settings is
 * where a person edits themselves; this is the record as the school holds it.
 */
export function MyProfileView({ profile }: { profile: ProfileDetail }) {
  const rooms = profile.rooms;

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center gap-2 pt-1 pb-2 text-center">
        <Avatar className="size-20">
          {profile.image_url ? (
            <AvatarImage src={profile.image_url} alt={profile.name ?? ""} />
          ) : null}
          <AvatarFallback className="text-xl">
            {getInitials(profile.name)}
          </AvatarFallback>
        </Avatar>
        <div>
          <p className="text-base font-semibold">{profile.name ?? "You"}</p>
          <span className="mt-1.5 inline-block rounded-chip bg-muted px-3 py-1 text-[12px] font-bold text-muted-foreground">
            {profile.designation?.trim() || profile.role_label}
          </span>
        </div>
      </div>

      <FieldList
        title="Account"
        fields={[
          { label: "Email", value: profile.email },
          { label: "Phone", value: formatPhone(profile.phone) },
          { label: "Staff ID", value: profile.staff_id },
          {
            label: "Rooms",
            value: rooms.length
              ? rooms.map((room) => room.name ?? `Room ${room.id}`).join(", ")
              : null,
          },
        ]}
      />

      <FieldList
        title="Employment"
        fields={[
          { label: "Designation", value: profile.designation },
          { label: "Department", value: profile.department },
          { label: "Qualification", value: profile.qualification },
          { label: "Experience", value: profile.experience },
          { label: "Joined on", value: formatDate(profile.joining_date) },
        ]}
      />

      <FieldList
        title="Personal"
        fields={[
          { label: "Gender", value: profile.gender },
          { label: "Date of birth", value: formatDate(profile.dob) },
          { label: "Speciality", value: specialityLabel(profile.disease) },
        ]}
      />

      <FieldList
        title="Address"
        fields={[
          { label: "Address", value: profile.address },
          { label: "City", value: profile.city },
          { label: "State", value: profile.state },
          { label: "Country", value: profile.country },
          { label: "Zip code", value: profile.zipcode },
        ]}
      />

      {/* The rooms again, as rows rather than one line — this is the part of
          the record a teacher actually looks up. */}
      <div>
        <p className="mb-2 text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
          My rooms
        </p>
        {rooms.length === 0 ? (
          <EmptyState
            title="No room yet"
            description="The office assigns rooms; yours will appear here."
          />
        ) : (
          <div className="space-y-2">
            {rooms.map((room) => (
              <div
                key={room.id}
                className="flex items-center gap-3 rounded-chip border border-border bg-card px-4 py-3"
              >
                <span className="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <DoorOpen className="size-4" />
                </span>
                <span className="truncate text-sm font-bold">
                  {room.name ?? `Room ${room.id}`}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** What the school calls this member of staff's speciality. */
function specialityLabel(disease: number | null): string | null {
  if (disease == null) return null;
  return DISEASE_TYPE[disease] ?? String(disease);
}

/** Label on the left, what it says on the right — the record's own shape. */
function FieldList({
  title,
  fields,
}: {
  title: string;
  fields: { label: string; value: ReactNode }[];
}) {
  return (
    <div className="rounded-chip border border-border bg-card px-4 py-1">
      <p className="mt-3 mb-1 text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
        {title}
      </p>
      <dl>
        {fields.map((field) => (
          <div
            key={field.label}
            className="flex items-start justify-between gap-4 border-t border-border py-2.5"
          >
            <dt className="text-xs text-muted-foreground">{field.label}</dt>
            <dd className="text-right text-[14px] font-semibold">
              {field.value || <span className="text-border">—</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
