"use client";

/**
 * Shift profile — mirrors the legacy `viewShiftModal` (CLAUDE.md §4): shift timing, hours,
 * status, created-on, and the cards of teachers currently assigned to the shift (each
 * links to the staff detail page).
 */
import type { ReactNode } from "react";
import Link from "next/link";

import { ROUTES } from "@/config/routes";
import { getInitials } from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import type { ShiftDetail } from "../types";

function Info({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{value || "-"}</dd>
    </div>
  );
}

export function ShiftDetailView({ shift }: { shift: ShiftDetail }) {
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 pt-6">
          <h2 className="text-xl font-semibold">{shift.name ?? "-"}</h2>
          {shift.is_active ? (
            <Badge variant="success">Active</Badge>
          ) : (
            <Badge variant="neutral">Inactive</Badge>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Shift information</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Info label="Shift Name" value={shift.name} />
            <Info
              label="Shift Timing"
              value={
                shift.start_time && shift.end_time
                  ? `${formatTimeLabel(shift.start_time)} - ${formatTimeLabel(shift.end_time)}`
                  : "-"
              }
            />
            <Info label="Shift Hours" value={shift.shift_hours} />
            <Info
              label="Status"
              value={shift.is_active ? "Active" : "Inactive"}
            />
            <Info label="Created On" value={shift.created_on} />
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Assigned staff ({shift.teachers.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {shift.teachers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No staff are currently assigned to this shift.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {shift.teachers.map((t) => (
                <Link
                  key={t.id}
                  href={ROUTES.schoolAdmin.staffDetail(t.id)}
                  className="flex items-center gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/40"
                >
                  <Avatar className="size-10">
                    {t.image_url ? (
                      <AvatarImage src={t.image_url} alt={t.name ?? ""} />
                    ) : null}
                    <AvatarFallback>{getInitials(t.name)}</AvatarFallback>
                  </Avatar>
                  <span className="text-sm font-medium">{t.name ?? "-"}</span>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
