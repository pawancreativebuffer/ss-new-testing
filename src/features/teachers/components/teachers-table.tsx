"use client";

/**
 * Staff list — mirrors the legacy `TeacherController` DataTable (CLAUDE.md §4) on the
 * shared ServerDataTable.
 *
 * Columns: Sr No. · Teacher Name · Email · Mobile Number · Department · Shift ·
 * Designation · Joined Date · Action. Filters: Speciality (disease) + Gender. Row actions
 * follow the legacy role rules: Edit (Admin/School Admin) · View (all) · Delete (School
 * Admin). The "Shift" column shows the current assignment once the Shifts module lands.
 */
import { useState, useTransition } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  DISEASE_TYPE,
  OFFICE_ROLES,
  ROLE,
  type Role,
} from "@/config/constants";
import { ROUTES } from "@/config/routes";
import type { ExportDataset } from "@/lib/export";
import { formatDate, formatPhone, getInitials, uploadUrl } from "@/lib/format";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
  deleteTeacherAction,
  exportTeachersAction,
  listTeachersAction,
} from "../actions";
import type { TeacherListItem } from "../types";

const SPECIALITY_OPTIONS = [
  { value: "all", label: "All" },
  ...Object.entries(DISEASE_TYPE).map(([id, name]) => ({
    value: id,
    label: name,
  })),
];
const GENDER_OPTIONS = [
  { value: "all", label: "All" },
  { value: "Male", label: "Male" },
  { value: "Female", label: "Female" },
  { value: "Other", label: "Other" },
  { value: "non-specific", label: "Non Specific" },
];

export function TeachersTable() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  /* Changing staff: the office, or Write on Staff list. Adding and removing
     them: Admin. */
  const canEdit = useCan("staff", "write") ?? user?.role === ROLE.SCHOOL_ADMIN;
  const canAdd = useCan("staff", "admin") ?? user?.role === ROLE.SCHOOL_ADMIN;
  const canDelete =
    useCan("staff", "admin") ?? OFFICE_ROLES.includes(user?.role as Role);

  const [toDelete, setToDelete] = useState<TeacherListItem | null>(null);
  const [isDeleting, startDelete] = useTransition();

  const list = usePaginatedList<
    TeacherListItem,
    { disease: string; gender: string }
  >({
    // No `urlKey` → list state (sort/filter/search/page) is kept in memory only, not
    // mirrored to the URL. Sorting/filtering still runs server-side via the API.
    queryKey: ["teachers"],
    pageSize: 20,
    /* The order the app opens this list in. */
    initialSort: { sortBy: "name", sortDir: "asc" },
    initialFilters: { disease: "", gender: "" },
    fetcher: ({ page, pageSize, search, sortBy, sortDir, disease, gender }) =>
      listTeachersAction({
        page,
        pageSize,
        search,
        sortBy,
        sortDir,
        disease: !disease || disease === "all" ? undefined : Number(disease),
        gender: !gender || gender === "all" ? undefined : gender,
      }),
  });

  const exportData = async (): Promise<ExportDataset> => {
    const items = await exportTeachersAction({
      search: list.searchInput || undefined,
      disease:
        !list.filters.disease || list.filters.disease === "all"
          ? undefined
          : Number(list.filters.disease),
      gender:
        !list.filters.gender || list.filters.gender === "all"
          ? undefined
          : list.filters.gender,
    });
    return {
      filename: "staff",
      title: "Staff",
      headers: [
        "Sr No.",
        "Staff Name",
        "Email",
        "Mobile Number",
        "Department",
        "Designation",
        "Joined Date",
        "Gender",
        "Disease",
      ],
      rows: items.map((t, i) => [
        i + 1,
        t.name,
        t.email,
        formatPhone(t.phone),
        t.department,
        t.designation,
        formatDate(t.joining_date),
        t.gender,
        t.disease != null ? (DISEASE_TYPE[t.disease] ?? String(t.disease)) : "",
      ]),
    };
  };

  const onConfirmDelete = () => {
    if (!toDelete) return;
    startDelete(async () => {
      const result = await deleteTeacherAction(toDelete.id);
      if (!result.ok) {
        /* The staff member is still on the list, so the question still
           stands. */
        toast.error(result.error);
        return;
      }
      toast.success(`${toDelete.name ?? "Staff member"} deleted.`);
      setToDelete(null);
      await queryClient.invalidateQueries({ queryKey: ["teachers"] });
    });
  };

  const [confirmDelete] = useOnce(onConfirmDelete);

  const columns: DataColumn<TeacherListItem>[] = [
    {
      id: "name",
      header: "Staff Name",
      sortable: true,
      cell: (t) => (
        <Link
          href={ROUTES.schoolAdmin.staffDetail(t.id)}
          className="flex items-center gap-2 font-medium hover:underline"
        >
          <Avatar className="size-8">
            {t.image ? (
              <AvatarImage
                src={uploadUrl(t.image) ?? undefined}
                alt={t.name ?? ""}
              />
            ) : null}
            <AvatarFallback className="text-xs">
              {getInitials(t.name)}
            </AvatarFallback>
          </Avatar>
          {t.name ?? "—"}
        </Link>
      ),
    },
    { id: "email", header: "Email", cell: (t) => t.email ?? "N/A" },
    { id: "phone", header: "Mobile Number", cell: (t) => formatPhone(t.phone) },
    {
      id: "department",
      header: "Department",
      sortable: true,
      cell: (t) => t.department ?? "N/A",
    },
    {
      id: "shift",
      header: "Shift",
      cell: (t) => t.shift_name ?? "N/A",
    },
    {
      id: "designation",
      header: "Designation",
      sortable: true,
      cell: (t) => t.designation ?? "N/A",
    },
    {
      id: "joined",
      header: "Joined Date",
      sortable: true,
      cell: (t) => formatDate(t.joining_date),
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (t) => (
        <div className="flex items-center justify-end gap-1">
          {canEdit ? (
            <Button
              variant="soft-success"
              size="icon"
              className="size-8 rounded-chip"
              title="Edit"
              render={<Link href={ROUTES.schoolAdmin.staffEdit(t.id)} />}
            >
              <Pencil className="size-4" />
            </Button>
          ) : null}
          <Button
            variant="soft-info"
            size="icon"
            className="size-8 rounded-chip"
            title="View"
            render={<Link href={ROUTES.schoolAdmin.staffDetail(t.id)} />}
          >
            <Eye className="size-4" />
          </Button>
          {canDelete ? (
            <Button
              variant="soft-danger"
              size="icon"
              className="size-8 rounded-chip"
              title="Delete"
              onClick={() => setToDelete(t)}
            >
              <Trash2 className="size-4" />
            </Button>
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
        rowKey={(t) => t.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No staff found."
        sort={list.sort}
        onToggleSort={list.toggleSort}
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search staff…"
        filters={
          <FilterMenu
            values={list.filters}
            defaults={{ disease: "", gender: "" }}
            onApply={list.applyFilters}
          >
            {(draft, set) => (
              <>
                <FilterField label="Speciality">
                  <FormSelect
                    value={draft.disease}
                    onChange={(v) => set("disease", v)}
                    options={SPECIALITY_OPTIONS}
                    placeholder="Select Speciality"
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
          <>
            {canAdd ? (
              <Button render={<Link href={ROUTES.schoolAdmin.staffNew} />}>
                <Plus className="size-4" /> Add Staff
              </Button>
            ) : null}
          </>
        }
      />

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>Delete staff member?</ConfirmDialogTitle>
            <ConfirmDialogDescription>
              <strong>{toDelete?.name ?? "This staff member"}</strong> comes off
              the staff list and out of their rooms, and can no longer sign in.
              Everything they recorded stays where it is.
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogClose render={<Button variant="outline" />}>
              Cancel
            </ConfirmDialogClose>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={isDeleting}
            >
              {isDeleting ? "Deleting…" : "Delete"}
            </Button>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </>
  );
}
