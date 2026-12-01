"use client";

/**
 * Students list — mirrors the legacy `KidsController` DataTable (verbatim columns,
 * labels, filters and row actions; CLAUDE.md §4), built on the shared ServerDataTable.
 *
 * Columns: Sr No. · Student's Name · Guardian Contact · Room · Added By · Action.
 * Filters: Diagnosis + Gender + Attendance Status. Row actions: Medication logs · View ·
 * Edit · Delete, plus a Status toggle shown only to School Admins (legacy rule). When an
 * Attendance Status filter is active (legacy `attendance_status` query param), today's
 * "Check In / Out" column is shown.
 */
import { useState, useTransition } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, Pencil, Pill, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { DISEASE_TYPE, OFFICE_ROLES, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import type { ExportDataset } from "@/lib/export";
import { formatPhone, getInitials, uploadUrl } from "@/lib/format";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  FilterField,
  FilterMenu,
  FormSelect,
  ServerDataTable,
  useOnce,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import {
  deleteStudentAction,
  exportStudentsAction,
  listStudentsAction,
  setStudentStatusAction,
} from "../actions";
import type { StudentListItem } from "../types";

const DIAGNOSIS_OPTIONS = [
  { value: "all", label: "All" },
  ...Object.values(DISEASE_TYPE).map((name) => ({ value: name, label: name })),
  { value: "non-specific", label: "Non Specific" },
];
const GENDER_OPTIONS = [
  { value: "all", label: "All" },
  { value: "Male", label: "Male" },
  { value: "Female", label: "Female" },
  { value: "Other", label: "Other" },
  { value: "non-specific", label: "Non Specific" },
];
/** On the roll, or not — the app's own two. */
const STATUS_OPTIONS = [
  { value: "", label: "Any" },
  { value: "1", label: "Active" },
  { value: "0", label: "Inactive" },
];
const ATTENDANCE_OPTIONS = [
  { value: "", label: "Anyone" },
  { value: "present", label: "Present today" },
  { value: "absent", label: "Absent today" },
];
const asAttendance = (v: string): "present" | "absent" | undefined =>
  v === "present" || v === "absent" ? v : undefined;

export function StudentsTable({
  initialAttendanceStatus,
}: {
  initialAttendanceStatus?: "present" | "absent";
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isSchoolAdmin =
    useCan("students", "admin") ?? OFFICE_ROLES.includes(user?.role as Role);
  /*
   * Enrolling a child, editing their record, taking them off the roll — the
   * office's work. A teacher opens the children on their own roster and keeps
   * the day's care; the phone app shows them no Add, no pencil and no bin
   * either, and the server refuses the calls behind them.
   */
  const isOffice =
    useCan("students", "admin") ?? OFFICE_ROLES.includes(user?.role as Role);
  /* The pencil: Write on Students edits; adding and removing stay Admin. */
  const canEditRecord =
    useCan("students", "write") ?? OFFICE_ROLES.includes(user?.role as Role);

  /* The medication log is Medications & physicians, its own module. */
  const seesCare = useCan("student_health", "read") ?? true;
  /* The guardian's number is Parents: No access leaves its column out. */
  const seesParents = useCan("parents", "read") ?? true;

  const [toDelete, setToDelete] = useState<StudentListItem | null>(null);
  const [isDeleting, startDelete] = useTransition();
  const [isToggling, startToggle] = useTransition();

  const list = usePaginatedList<
    StudentListItem,
    { disease: string; gender: string; attendance: string; status: string }
  >({
    // No `urlKey` → list state (sort/filter/search/page) is kept in memory only, not
    // mirrored to the URL. Sorting/filtering still runs server-side via the API.
    queryKey: ["students"],
    pageSize: 20,
    /* A→Z by name, the order the app opens this list in — the server's
       own default sorts by last name, which read as no order at all. */
    initialSort: { sortBy: "name", sortDir: "asc" },
    initialFilters: {
      disease: "",
      gender: "",
      attendance: initialAttendanceStatus ?? "",
      status: "",
    },
    fetcher: ({
      page,
      pageSize,
      search,
      sortBy,
      sortDir,
      disease,
      gender,
      attendance,
      status,
    }) =>
      listStudentsAction({
        page,
        pageSize,
        search,
        sortBy,
        sortDir,
        disease: !disease || disease === "all" ? undefined : disease,
        gender: !gender || gender === "all" ? undefined : gender,
        attendance_status: asAttendance(attendance),
        status: status === "" ? undefined : Number(status),
      }),
  });

  // Show today's Check In / Out column whenever an attendance filter is active (legacy rule).
  const showAttendance = asAttendance(list.filters.attendance) !== undefined;

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["students"] });

  const exportData = async (): Promise<ExportDataset> => {
    const items = await exportStudentsAction({
      search: list.searchInput || undefined,
      disease:
        !list.filters.disease || list.filters.disease === "all"
          ? undefined
          : list.filters.disease,
      gender:
        !list.filters.gender || list.filters.gender === "all"
          ? undefined
          : list.filters.gender,
    });
    return {
      filename: "students",
      title: "Students",
      headers: [
        "Sr No.",
        "Student's Name",
        ...(seesParents ? ["Guardian Contact"] : []),
        "Room",
      ],
      rows: items.map((s, i) => [
        i + 1,
        s.name,
        ...(seesParents ? [formatPhone(s.guardian_phone_number)] : []),
        [s.room_name, s.part_time_room_name].filter(Boolean).join(" · "),
      ]),
    };
  };

  const onToggle = (student: StudentListItem, next: boolean) =>
    startToggle(async () => {
      const result = await setStudentStatusAction(student.id, next ? 1 : 0);
      if (result.ok) {
        /* The row moves out of the list once it is off the roll, so the change
           is said out loud rather than left to the row's disappearance. */
        const who = student.name ?? "Student";
        toast.success(
          next
            ? `${who} is active again.`
            : `${who} is now inactive — their record stays on file.`,
        );
        await invalidate();
      } else toast.error(result.error);
    });

  const onConfirmDelete = () => {
    if (!toDelete) return;
    startDelete(async () => {
      const result = await deleteStudentAction(toDelete.id);
      if (!result.ok) {
        /* The student is still on the list, so the question still stands. */
        toast.error(result.error);
        return;
      }
      toast.success(`${toDelete.name ?? "Student"} deleted.`);
      setToDelete(null);
      await invalidate();
    });
  };

  /* `isToggling` and `isDeleting` only reach the control on the next render, so
     a second press in the same frame got through and ran the write again. */
  const [toggleStatus] = useOnce(onToggle);
  const [confirmDelete] = useOnce(onConfirmDelete);

  const columns: DataColumn<StudentListItem>[] = [
    {
      id: "name",
      header: "Student's Name",
      sortable: true,
      cell: (s) => (
        <Link
          href={ROUTES.schoolAdmin.studentDetail(s.id)}
          className="flex items-center gap-2 font-medium hover:underline"
        >
          <Avatar className="size-8">
            {s.image ? (
              <AvatarImage
                src={uploadUrl(s.image) ?? undefined}
                alt={s.name ?? ""}
              />
            ) : null}
            <AvatarFallback className="text-xs">
              {getInitials(s.name)}
            </AvatarFallback>
          </Avatar>
          {s.name ?? "—"}
        </Link>
      ),
    },
    ...(seesParents
      ? [
          {
            id: "guardian",
            header: "Guardian Contact",
            sortable: true,
            cell: (s: StudentListItem) => formatPhone(s.guardian_phone_number),
          },
        ]
      : []),
    {
      /* Both rooms, as the phone's roster shows them: a child can sit in a
         full-time room and a part-time group, and naming only the first makes
         the two screens disagree about the same child. */
      id: "room",
      header: "Room",
      cell: (s) =>
        [s.room_name, s.part_time_room_name].filter(Boolean).join(" · ") ||
        "N/A",
    },
    ...(showAttendance
      ? [
          {
            id: "attendance",
            header: "Check In / Out",
            cell: (s: StudentListItem) => (
              <div className="text-xs leading-tight">
                <div>In: {s.attendance_intime ?? "N/A"}</div>
                <div>Out: {s.attendance_outtime ?? "N/A"}</div>
              </div>
            ),
          } satisfies DataColumn<StudentListItem>,
        ]
      : []),
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (s) => (
        <div className="flex items-center justify-end gap-1">
          {seesCare ? (
            <Button
              variant="soft-warning"
              size="icon"
              className="size-8 rounded-chip"
              title="Medication logs"
              render={
                <Link href={ROUTES.schoolAdmin.studentMedicationLog(s.id)} />
              }
            >
              <Pill className="size-4" />
            </Button>
          ) : null}
          <Button
            variant="soft-info"
            size="icon"
            className="size-8 rounded-chip"
            title="View"
            render={<Link href={ROUTES.schoolAdmin.studentDetail(s.id)} />}
          >
            <Eye className="size-4" />
          </Button>
          {canEditRecord ? (
            <Button
              variant="soft-success"
              size="icon"
              className="size-8 rounded-chip"
              title="Edit"
              render={<Link href={ROUTES.schoolAdmin.studentEdit(s.id)} />}
            >
              <Pencil className="size-4" />
            </Button>
          ) : null}
          {isOffice ? (
            <Button
              variant="soft-danger"
              size="icon"
              className="size-8 rounded-chip"
              title="Delete"
              onClick={() => setToDelete(s)}
            >
              <Trash2 className="size-4" />
            </Button>
          ) : null}
          {isSchoolAdmin ? (
            <Switch
              checked={s.status === 1}
              disabled={isToggling}
              onCheckedChange={(checked) => toggleStatus(s, checked)}
              aria-label="Toggle status"
              className="ml-1"
            />
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <>
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(s) => s.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No students found."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search students…"
        filters={
          <FilterMenu
            values={list.filters}
            defaults={{ disease: "", gender: "", attendance: "", status: "" }}
            onApply={list.applyFilters}
          >
            {(draft, set) => (
              <>
                <FilterField label="Diagnosis">
                  <FormSelect
                    value={draft.disease}
                    onChange={(v) => set("disease", v)}
                    options={DIAGNOSIS_OPTIONS}
                    placeholder="Select Diagnosis"
                    className="w-full"
                  />
                </FilterField>
                <FilterField label="Gender">
                  <FormSelect
                    value={draft.gender}
                    onChange={(v) => set("gender", v)}
                    options={GENDER_OPTIONS}
                    placeholder="Select Gender"
                    className="w-full"
                  />
                </FilterField>
                {/* The dashboard's Present/Absent cards land here with this
                    set; it was applied but never shown, so nothing said why
                    the list was short and nothing could clear it. */}
                <FilterField label="Status">
                  <FormSelect
                    value={draft.status}
                    onChange={(v) => set("status", v)}
                    options={STATUS_OPTIONS}
                    placeholder="Any"
                    className="w-full"
                  />
                </FilterField>
                <FilterField label="Today's attendance">
                  <FormSelect
                    value={draft.attendance}
                    onChange={(v) => set("attendance", v)}
                    options={ATTENDANCE_OPTIONS}
                    placeholder="Anyone"
                    className="w-full"
                  />
                </FilterField>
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
        sort={list.sort}
        onToggleSort={list.toggleSort}
        exportData={exportData}
        headerActions={
          isOffice ? (
            <Button render={<Link href={ROUTES.schoolAdmin.studentNew} />}>
              <Plus className="size-4" /> Add New
            </Button>
          ) : null
        }
      />

      <Dialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete student?</DialogTitle>
            <DialogDescription>
              <strong>{toDelete?.name ?? "This student"}</strong> comes off the
              roster and out of their room. Their attendance, notes, media and
              incident reports stay on file.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={isDeleting}
            >
              {isDeleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
