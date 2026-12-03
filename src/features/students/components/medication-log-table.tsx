"use client";

/**
 * A student's medication log — one card per dose (legacy `medicationLogs.blade.php`).
 *
 * The same facts the legacy table had — who gave it, what, when, how much, and
 * whether it is done — read as a list rather than as eight columns, because this
 * opens in a narrow panel and half of them fell off the edge. There is no export
 * here: a panel is for reading one child's log, and the school's own exports
 * live on the pages that list everybody.
 */
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { formatDate } from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { useCan } from "@/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useOnce } from "@/shared/ui";

import { markMedicationLogAction } from "../actions";
import type { MedicationLogItem } from "../types";

export function MedicationLogTable({
  kidId,
  logs,
}: {
  kidId: number;
  logs: MedicationLogItem[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const onMark = (logId: number) =>
    startTransition(async () => {
      const res = await markMedicationLogAction(kidId, logId);
      if (res.ok) {
        toast.success("Marked as given.");
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });

  const [markGiven] = useOnce(onMark);
  /* Giving a dose is Write on Medications & physicians for a written role -
     the level the server asks for. Read only reads the log. */
  const canGive = useCan("student_health", "write") ?? true;

  return (
    <div className="space-y-4">
      {/*
        A card per dose, not a row of a spreadsheet.

        Eight columns in a 600px panel meant Date and Status were always off the
        right edge, and the one thing a person opens this for — was it given? —
        was the column they could not see. Each dose is a line now: what it is,
        how much and when underneath, and its standing on the right, which is
        how the phone shows the same log.
      */}
      {logs.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-1.5 rounded-card-sm border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
          <p className="text-sm font-medium">No medication logs</p>
          <p className="text-xs text-muted-foreground">
            Doses appear here once this student has medication on file.
          </p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {logs.map((log) => {
            const given = log.status === 1;
            return (
              <li
                key={log.id}
                className="flex items-center gap-3 rounded-card-sm border border-border bg-card p-3.5 shadow-card"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">
                    {log.medication_name ?? "Medication"}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {log.dosage ? `${log.dosage} · ` : ""}
                    {formatDate(log.date)}
                    {log.medication_time
                      ? ` · ${formatTimeLabel(log.medication_time)}`
                      : ""}
                  </p>
                  {given && log.teacher_name ? (
                    <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                      Given by {log.teacher_name}
                    </p>
                  ) : null}
                </div>

                {/* Done or waiting — never both, so they share one slot. */}
                {given ? (
                  <Badge className="shrink-0 bg-success-soft text-success-foreground">
                    Given
                  </Badge>
                ) : !canGive ? (
                  <Badge variant="secondary" className="shrink-0">
                    Waiting
                  </Badge>
                ) : (
                  <Button
                    size="sm"
                    className="shrink-0 bg-success text-white hover:bg-success/90"
                    disabled={isPending}
                    onClick={() => markGiven(log.id)}
                  >
                    Mark given
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
