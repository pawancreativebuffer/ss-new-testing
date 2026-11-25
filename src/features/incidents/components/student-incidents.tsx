"use client";

/**
 * A student's incident reports, drawn as the app draws them.
 *
 * What happened is the heading, and how the report stands is a tinted chip
 * beside it at the top — green settled, coral turned down, amber still waiting.
 * The first aid given sits under it, and the date, the time and who filed it on
 * one quiet line at the bottom. The card used to label its own two fields
 * ("Nature of Injury/Incident", "Date/time") and put the chip in the middle of
 * the row, which read as a form rather than as a report.
 */
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Plus } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { formatDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { EmptyState, StatusBadge, type StatusTone } from "@/shared/ui";

import { getStudentIncidentsAction } from "../actions";
import { INCIDENT_STATUS } from "../types";

/** "Aug 30, 2026" — the date as the app writes it, not `08-30-2026`. */
function longDate(date: string | null): string | null {
  if (!date) return null;
  const written = formatDate(date, "MMM d, yyyy");
  return written === "—" ? null : written;
}

/** `HH:mm:ss` → `h:mm A` (the time as the report records it). */
function formatTime(time: string | null): string {
  if (!time) return "";
  const [hStr, mStr] = time.split(":");
  let h = Number(hStr);
  const m = mStr ?? "00";
  if (Number.isNaN(h)) return time;
  const period = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${period}`;
}

function statusTone(status: number): StatusTone {
  if (status === INCIDENT_STATUS.APPROVED) return "success";
  if (status === INCIDENT_STATUS.REJECTED) return "danger";
  return "warning";
}

export function StudentIncidents({
  studentId,
  /** Staff file reports; a family only reads them. */
  canAdd = false,
}: {
  studentId: number;
  canAdd?: boolean;
}) {
  const { data: incidents = [], isLoading } = useQuery({
    queryKey: ["incidents", "student", studentId],
    queryFn: () => getStudentIncidentsAction(studentId),
  });

  return (
    <>
      <div className="mb-3 flex items-center gap-2">
        <p className="flex-1 text-[14px] font-bold">
          Incidents ({incidents.length})
        </p>
        {canAdd ? (
          <Button
            variant="soft-danger"
            size="sm"
            className="rounded-chip"
            render={
              <Link
                href={`${ROUTES.schoolAdmin.incidentNew}?student=${studentId}`}
              />
            }
          >
            <Plus className="mr-1 size-4" />
            Add
          </Button>
        ) : null}
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : incidents.length === 0 ? (
        <EmptyState
          title="No incidents"
          description="This student has no incident reports."
        />
      ) : (
        <div className="space-y-2.5">
          {incidents.map((inc) => (
            <Link
              key={inc.id}
              href={ROUTES.schoolAdmin.incidentDetail(inc.id)}
              className="block rounded-chip border border-border bg-card p-3.5 transition-colors hover:bg-muted/40"
            >
              <div className="flex items-start gap-2">
                <p className="line-clamp-2 flex-1 text-sm font-bold">
                  {inc.nature_of_injury || "Incident"}
                </p>
                {inc.status_label ? (
                  <StatusBadge
                    tone={statusTone(inc.status)}
                    className="shrink-0"
                  >
                    {inc.status_label.toUpperCase()}
                  </StatusBadge>
                ) : null}
              </div>

              {inc.first_aid_administered?.trim() ? (
                <p className="mt-1 line-clamp-3 text-xs leading-5 text-muted-foreground">
                  First aid: {inc.first_aid_administered}
                </p>
              ) : null}

              <div className="mt-1.5 flex items-center gap-1.5 text-[12px] text-muted-foreground">
                <CalendarDays className="size-3 shrink-0" />
                <span>
                  {longDate(inc.incident_date) ?? "No date"}
                  {inc.incident_time
                    ? ` · ${formatTime(inc.incident_time)}`
                    : ""}
                </span>
                {inc.teacher_name ? (
                  <span className="ml-auto truncate">{inc.teacher_name}</span>
                ) : null}
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
