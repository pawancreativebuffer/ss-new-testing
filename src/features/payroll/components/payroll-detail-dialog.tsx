"use client";

/**
 * Payroll detail — individual punches for a teacher-day (legacy `payrolls/show.blade.php`).
 * Opened from the payroll table's "View Details" action.
 * Supports:
 * - Viewing Check-In / Check-Out times, Total Hours, and Today Salary
 * - Edit punch (opens EditPayrollDialog)
 * - Delete single punch (soft-deletes punch and recalculates day's salary)
 * - Remarks and the leave type, on the punch they belong to
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LogIn, LogOut, Pencil, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";

import { formatCurrency } from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { EmptyState } from "@/shared/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { deletePayrollPunchAction, getPayrollDetailAction } from "../actions";
import type { PayrollDetailRow, PayrollItem } from "../types";
import { EditPayrollDialog } from "./edit-payroll-dialog";

/** One figure in the day's summary — a label above the number it names. */
function Figure({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "success" | "destructive";
}) {
  return (
    <div>
      <p className="text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
        {label}
      </p>
      <p
        className={cn(
          "mt-0.5 text-[14px] font-bold",
          tone === "success" && "text-success-foreground",
          tone === "destructive" && "text-destructive",
        )}
      >
        {value}
      </p>
    </div>
  );
}

export function PayrollDetailDialog({
  row,
  open,
  onOpenChange,
  isSchoolAdmin = true,
  canDelete = isSchoolAdmin,
}: {
  row: PayrollItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isSchoolAdmin?: boolean;
  /** Deleting an entry — Admin on Payroll for a written role. */
  canDelete?: boolean;
}) {
  const queryClient = useQueryClient();
  const [editingPunch, setEditingPunch] = useState<PayrollDetailRow | null>(
    null,
  );
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const {
    data: rows = [],
    isFetching: loading,
    refetch,
  } = useQuery({
    queryKey: ["payroll", "detail", row?.teacher_id, row?.date_raw],
    queryFn: () =>
      getPayrollDetailAction({
        teacher_id: row!.teacher_id,
        date: row!.date_raw,
      }),
    enabled: open && row !== null,
  });

  /*
   * The browser's own confirm box, replaced by the portal's.
   *
   * `window.confirm` is the one dialog in the product that looks like nothing
   * else in it — grey, top-of-screen, and unstyled — and it was guarding a punch
   * that is somebody's paid hours.
   */
  const [toDeletePunch, setToDeletePunch] = useState<number | null>(null);

  const confirmDeletePunch = async () => {
    const id = toDeletePunch;
    if (id == null) return;
    setDeletingId(id);
    try {
      const res = await deletePayrollPunchAction({ id });
      if (res.ok) {
        toast.success("Attendance punch deleted successfully.");
        setToDeletePunch(null);
        await refetch();
        queryClient.invalidateQueries({ queryKey: ["payroll"] });
      } else {
        toast.error(res.error);
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{row?.teacher_name ?? "Staff"}</DialogTitle>
            <DialogDescription>
              {row?.date ?? ""}
              {row?.shift ? ` · ${row.shift}` : ""}
            </DialogDescription>
          </DialogHeader>

          {/* What the day came to, before the punches it was added up from. */}
          {row ? (
            <div className="rounded-chip border border-border bg-card px-4 py-3">
              <div className="grid grid-cols-3 gap-3">
                <Figure label="Hours" value={row.totalhours || "—"} />
                <Figure label="Overtime" value={row.overtime || "—"} />
                <Figure
                  label="Status"
                  value={row.timestatus || "—"}
                  tone={
                    row.timestatus === "Completed" ? "success" : "destructive"
                  }
                />
              </div>
              <div className="mt-3 grid grid-cols-3 gap-3 border-t border-border pt-3">
                <Figure
                  label="Day pay"
                  value={formatCurrency(row.today_salary)}
                  tone="success"
                />
                <Figure
                  label="Overtime pay"
                  value={formatCurrency(row.overtime_salary)}
                  tone="success"
                />
                <Figure
                  label="Total pay"
                  value={formatCurrency(row.today_salary + row.overtime_salary)}
                  tone="success"
                />
              </div>
              {row.instatus_detail || row.outstatus_detail ? (
                <p className="mt-3 text-[12px] leading-5 text-muted-foreground">
                  {[row.instatus_detail, row.outstatus_detail]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              ) : null}
            </div>
          ) : null}

          {/* The punches themselves — one card each, as on the phone. */}
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : rows.length === 0 ? (
            <EmptyState
              title="No punches"
              description="Nothing was recorded for this day."
            />
          ) : (
            <div className="space-y-2.5">
              {rows.map((r) => (
                <div
                  key={r.id}
                  className="rounded-chip border border-border px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex flex-1 items-center gap-1.5 text-[14px] font-bold">
                      <LogIn className="size-3.5 text-success-foreground" />
                      {formatTimeLabel(r.checkin) ?? "—"}
                    </span>
                    <span className="flex flex-1 items-center gap-1.5 text-[14px] font-bold">
                      <LogOut className="size-3.5 text-muted-foreground" />
                      {formatTimeLabel(r.checkout) ?? "—"}
                    </span>
                    <span className="text-xs font-bold text-muted-foreground">
                      {r.totalhours}
                    </span>
                  </div>

                  {r.leave_type || r.remarks ? (
                    <p className="mt-2 text-[12px] leading-5 text-muted-foreground">
                      {r.leave_type ? `${r.leave_type}. ` : ""}
                      {r.remarks ?? ""}
                    </p>
                  ) : null}

                  <div className="mt-3 flex items-center gap-2">
                    {isSchoolAdmin ? (
                      <>
                        <Button
                          variant="soft-success"
                          size="icon"
                          className="size-8 rounded-chip"
                          onClick={() => setEditingPunch(r)}
                          title="Edit this entry"
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        {canDelete ? (
                          <Button
                            variant="soft-danger"
                            size="icon"
                            className="size-8 rounded-chip"
                            onClick={() => setToDeletePunch(r.id)}
                            disabled={deletingId === r.id}
                            title="Delete this entry"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        ) : null}
                      </>
                    ) : null}

                    <span className="flex-1" />

                    {r.today_salary > 0 ? (
                      <span className="flex items-center gap-1.5 text-[12px] font-bold text-success-foreground">
                        <Wallet className="size-3.5" />
                        {formatCurrency(r.today_salary)}
                      </span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Punch Dialog */}
      <EditPayrollDialog
        punch={editingPunch}
        open={editingPunch !== null}
        onOpenChange={(o) => {
          if (!o) setEditingPunch(null);
        }}
        onDone={() => {
          refetch();
          queryClient.invalidateQueries({ queryKey: ["payroll"] });
        }}
      />

      <ConfirmDialog
        open={toDeletePunch !== null}
        onOpenChange={(open) => {
          if (!open) setToDeletePunch(null);
        }}
        title="Delete this attendance punch?"
        description="The day's hours are recalculated without it. Nothing else on the timesheet changes."
        confirmLabel="Delete"
        destructive
        loading={deletingId !== null}
        onConfirm={() => void confirmDeletePunch()}
        className="z-[60]"
        overlayClassName="z-[59]"
      />
    </>
  );
}
