"use client";

/**
 * Incidents list — mirrors the legacy `IncidentController` DataTable (PHASE_5_PLAN §5b) on the
 * shared ServerDataTable.
 *
 * Columns: Sr No. · Nature of Injury · Teacher · First Aid · Incident Date · Incident Time
 * (h:mm A) · Status (Pending/Approved/Rejected badge) · Action (View · Edit · Download ·
 * Sign[teacher] · Delete[admin]). TEACHER sees only approved incidents in their rooms;
 * SCHOOL_ADMIN sees all (scoping applied server-side). Search hits nature_of_injury.
 */
import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Download, Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import type { ExportDataset } from "@/lib/export";
import { formatDate } from "@/lib/format";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
/*
 * A question with two buttons is not a panel of work — deletes stay centred,
 * where the eye already is when the button is pressed.
 */
import {
  Dialog as ConfirmDialog,
  DialogClose as ConfirmDialogClose,
  DialogContent as ConfirmDialogContent,
  DialogDescription as ConfirmDialogDescription,
  DialogFooter as ConfirmDialogFooter,
  DialogHeader as ConfirmDialogHeader,
  DialogTitle as ConfirmDialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  FilterField,
  FilterMenu,
  FormSelect,
  ServerDataTable,
  StatusBadge,
  useOnce,
  usePaginatedList,
  type DataColumn,
  type StatusTone,
} from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";
import type { SelectOption } from "@/types";

import {
  deleteIncidentAction,
  exportIncidentsAction,
  listIncidentsAction,
} from "../actions";
import { INCIDENT_STATUS, type IncidentListItem } from "../types";
import { ApproveDialog } from "./approve-dialog";
import { DeclineDialog } from "./decline-dialog";
import { IncidentForm } from "./incident-form";

/** `HH:mm:ss` → `h:mm A` (legacy `incident_time` display format). */
function formatTime(time: string | null): string {
  if (!time) return "-";
  const [hStr, mStr] = time.split(":");
  let h = Number(hStr);
  const m = mStr ?? "00";
  if (Number.isNaN(h)) return time;
  const period = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${period}`;
}

/** Semantic status tone (dashboard design system): Approved → success, Rejected → danger,
 *  Pending → warning. */
function statusTone(status: number): StatusTone {
  if (status === INCIDENT_STATUS.APPROVED) return "success";
  if (status === INCIDENT_STATUS.REJECTED) return "danger";
  return "warning";
}

/** Where a report stands — the app's own four choices. */
const INCIDENT_STATUS_FILTER = [
  { value: "", label: "Any" },
  { value: "0", label: "Pending" },
  { value: "1", label: "Approved" },
  { value: "2", label: "Rejected" },
];

export function IncidentsTable({
  /** Which pile to open on, when the link that led here named one. */
  openOn,
  options,
}: {
  openOn?: string;
  options: { students: SelectOption[]; teachers: SelectOption[] };
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  /* Deciding: the office, or a written role with Admin on Incidents.
     Writing — reports, edits, deletes — is Write for a written role. */
  const isAdmin =
    useCan("incidents", "admin") ?? user?.role === ROLE.SCHOOL_ADMIN;
  const canWrite = useCan("incidents", "write") ?? true;
  /* Deleting a report is Admin on Incidents for a written role. */
  const canDelete = useCan("incidents", "admin") ?? true;

  const [creating, setCreating] = useState(false);
  const [toApprove, setToApprove] = useState<IncidentListItem | null>(null);
  const [toDecline, setToDecline] = useState<IncidentListItem | null>(null);
  const [toDelete, setToDelete] = useState<IncidentListItem | null>(null);

  /* The app's four: the student, where the report stands, and the days it
     falls between. */
  const list = usePaginatedList<
    IncidentListItem,
    { student: string; status: string; from: string; to: string }
  >({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["incidents"],
    pageSize: 20,
    /* The order the app opens this list in. */
    initialSort: { sortBy: "id", sortDir: "desc" },
    /*
     * Opened from the dashboard's "Incidents" block, this lands on the ones
     * waiting.
     *
     * That block counts the reports nobody has decided on yet, so a link from
     * it that opens the whole term's incidents answers a different question
     * than the one that was clicked — the reader then has to find the filter
     * and set it to the thing they were already looking at.
     */
    initialFilters: {
      student: "",
      status: openOn ?? "",
      from: "",
      to: "",
    },
    fetcher: ({ page, pageSize, search, sortBy, sortDir, ...filters }) =>
      listIncidentsAction({
        page,
        pageSize,
        search,
        sortBy,
        sortDir,
        student_id: filters.student ? Number(filters.student) : undefined,
        status: filters.status ? Number(filters.status) : undefined,
        start_date: filters.from || undefined,
        end_date: filters.to || undefined,
      }),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["incidents"] });

  const exportData = async (): Promise<ExportDataset> => {
    const items = await exportIncidentsAction({
      search: list.searchInput || undefined,
      student_id: list.filters.student
        ? Number(list.filters.student)
        : undefined,
      status: list.filters.status ? Number(list.filters.status) : undefined,
      start_date: list.filters.from || undefined,
      end_date: list.filters.to || undefined,
    });
    return {
      filename: "incidents",
      title: "Incidents",
      headers: [
        "Sr No.",
        "Nature of Injury",
        "Staff",
        "First Aid",
        "Incident Date",
        "Incident Time",
        "Status",
      ],
      rows: items.map((r, i) => [
        i + 1,
        r.nature_of_injury,
        r.teacher_name,
        r.first_aid_administered,
        r.incident_date,
        formatTime(r.incident_time),
        r.status_label,
      ]),
    };
  };

  const [onConfirmDelete, isDeleting] = useOnce(async () => {
    if (!toDelete) return;
    const res = await deleteIncidentAction(toDelete.id);
    if (res.ok) {
      toast.success("Incident deleted.");
      await invalidate();
    } else {
      toast.error(res.error);
    }
    setToDelete(null);
  });

  const columns: DataColumn<IncidentListItem>[] = [
    {
      id: "nature",
      header: "Nature of Injury",
      sortable: true,
      sortKey: "nature_of_injury",
      cell: (r) => (
        <Link
          href={ROUTES.schoolAdmin.incidentDetail(r.id)}
          className="font-medium hover:underline"
        >
          {r.nature_of_injury}
        </Link>
      ),
    },
    { id: "teacher", header: "Staff", cell: (r) => r.teacher_name ?? "-" },
    {
      id: "first_aid",
      header: "First Aid",
      sortable: true,
      sortKey: "first_aid_administered",
      cell: (r) => r.first_aid_administered ?? "-",
    },
    {
      id: "date",
      header: "Incident Date",
      sortable: true,
      sortKey: "incident_date",
      cell: (r) => (r.incident_date ? formatDate(r.incident_date) : "-"),
    },
    {
      id: "time",
      header: "Incident Time",
      sortable: true,
      sortKey: "incident_time",
      cell: (r) => formatTime(r.incident_time),
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      cell: (r) => (
        <StatusBadge tone={statusTone(r.status)}>{r.status_label}</StatusBadge>
      ),
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (r) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="soft-info"
            size="icon"
            className="size-8 rounded-chip"
            title="View"
            render={<Link href={ROUTES.schoolAdmin.incidentDetail(r.id)} />}
          >
            <Eye className="size-4" />
          </Button>
          {canWrite ? (
            <Button
              variant="soft-success"
              size="icon"
              className="size-8 rounded-chip"
              title="Edit"
              render={<Link href={ROUTES.schoolAdmin.incidentEdit(r.id)} />}
            >
              <Pencil className="size-4" />
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="icon"
            className="size-8"
            title="Download report"
            render={<a href={`/api/incidents/download/${r.id}`} />}
          >
            <Download className="size-4" />
          </Button>
          {isAdmin && r.status === INCIDENT_STATUS.PENDING ? (
            <>
              <Button size="sm" onClick={() => setToApprove(r)}>
                Approve
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setToDecline(r)}
              >
                Decline
              </Button>
            </>
          ) : null}
          {/* Delete is the office's and the child's own teachers' — the same
              rule the server applies, and the same one the detail page and the
              app's "Delete report" button have always offered. Every row a
              teacher is shown here is already one of their own rooms'. */}
          {canDelete ? (
            <Button
              variant="soft-danger"
              size="icon"
              className="size-8 rounded-chip"
              title="Delete"
              onClick={() => setToDelete(r)}
            >
              <Trash2 className="size-4" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        sort={list.sort}
        onToggleSort={list.toggleSort}
        emptyMessage="No incidents found."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search by nature of injury…"
        filters={
          <FilterMenu
            values={list.filters}
            defaults={{ student: "", status: "", from: "", to: "" }}
            onApply={list.applyFilters}
          >
            {(draft, set) => (
              <>
                <FilterField label="Student">
                  <FormSelect
                    value={draft.student}
                    onChange={(v) => set("student", v)}
                    options={[
                      { value: "", label: "Every student" },
                      ...options.students,
                    ]}
                    placeholder="Every student"
                    className="w-full"
                  />
                </FilterField>
                <FilterField label="Status">
                  <FormSelect
                    value={draft.status}
                    onChange={(v) => set("status", v)}
                    options={INCIDENT_STATUS_FILTER}
                    placeholder="Any"
                    className="w-full"
                  />
                </FilterField>
                <div className="grid grid-cols-2 gap-2">
                  <FilterField label="From" htmlFor="incident-from">
                    <Input
                      id="incident-from"
                      type="date"
                      value={draft.from}
                      onChange={(e) => set("from", e.target.value)}
                    />
                  </FilterField>
                  <FilterField label="To" htmlFor="incident-to">
                    <Input
                      id="incident-to"
                      type="date"
                      value={draft.to}
                      onChange={(e) => set("to", e.target.value)}
                    />
                  </FilterField>
                </div>
              </>
            )}
          </FilterMenu>
        }
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
        exportData={exportData}
        headerActions={
          canWrite ? (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> Add Incident
            </Button>
          ) : undefined
        }
      />

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report incident</DialogTitle>
            <DialogDescription>A new injury report.</DialogDescription>
          </DialogHeader>
          <IncidentForm
            mode="create"
            options={options}
            onCancel={() => setCreating(false)}
            onSuccess={async () => {
              setCreating(false);
              await invalidate();
            }}
          />
        </DialogContent>
      </Dialog>

      {toApprove ? (
        <ApproveDialog
          incidentId={toApprove.id}
          open={toApprove !== null}
          onOpenChange={(open) => !open && setToApprove(null)}
          onApproved={() => {
            setToApprove(null);
            void invalidate();
          }}
        />
      ) : null}

      {toDecline ? (
        <DeclineDialog
          incidentId={toDecline.id}
          open={toDecline !== null}
          onOpenChange={(open) => !open && setToDecline(null)}
          onDeclined={() => {
            setToDecline(null);
            void invalidate();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>Delete incident?</ConfirmDialogTitle>
            <ConfirmDialogDescription>
              The report comes off the list along with the children named on it
              and the signatures it carries. The school keeps a copy, but it
              cannot be brought back from here.
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogClose render={<Button variant="outline" />}>
              Cancel
            </ConfirmDialogClose>
            <Button
              variant="destructive"
              onClick={onConfirmDelete}
              disabled={isDeleting}
            >
              {isDeleting ? "Deleting…" : "Delete"}
            </Button>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </div>
  );
}
