"use client";

/**
 * Assessments index — kids that have goals in the selected period (legacy
 * `schoolManagement\AssessmentController@index`, CLAUDE.md §4). Columns: Sr No. · Student
 * Name · Period · Action (View · Edit [office only] · Download PDF). Filters: "Filter
 * by Period" (half-year) and "Filter by Teacher", reproducing the legacy DataTable header.
 */
import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Eye, Pencil } from "lucide-react";

import { OFFICE_ROLES, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import {
  FilterField,
  FilterMenu,
  FormSelect,
  ServerDataTable,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  listAssessmentStudentsAction,
  listPeriodsAction,
  teacherOptionsAction,
} from "../actions";
import type { AssessmentStudentRow } from "../types";

// Lazy-loaded detail view: opened in a dialog from the row actions instead of a full page.
const AssessmentDetailView = dynamic(() =>
  import("./assessment-detail-view").then((m) => m.AssessmentDetailView),
);

type Filters = { period: string; teacher: string };

export function AssessmentStudentsTable() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isSchoolAdmin = OFFICE_ROLES.includes(user?.role as Role);
  const [openKid, setOpenKid] = useState<AssessmentStudentRow | null>(null);

  const { data: periods = [] } = useQuery({
    queryKey: ["assessment-periods"],
    queryFn: () => listPeriodsAction(),
  });

  const { data: teachers = [] } = useQuery({
    queryKey: ["assessment-teacher-options"],
    queryFn: () => teacherOptionsAction(),
  });

  const list = usePaginatedList<AssessmentStudentRow, Filters>({
    // No `urlKey` → list state kept in memory only, not mirrored to the URL.
    // Sorting/filtering still runs server-side via the API.
    queryKey: ["assessment-students"],
    pageSize: 20,
    /* The order the app opens this list in. */
    initialSort: { sortBy: "name", sortDir: "asc" },
    initialFilters: { period: "", teacher: "all" },
    fetcher: ({ page, pageSize, search, sortBy, sortDir, period, teacher }) =>
      listAssessmentStudentsAction({
        page,
        pageSize,
        search,
        sortBy,
        sortDir,
        period: period || undefined,
        teacher: teacher && teacher !== "all" ? Number(teacher) : undefined,
      }),
  });

  /**
   * Period used for the PDF download (a report is always per half-year). Uses the selected period,
   * but falls back to the current period when the list filter is "All" or unset.
   */
  const pdfPeriod =
    list.filters.period && list.filters.period !== "all"
      ? list.filters.period
      : periods[0]?.value;

  const columns: DataColumn<AssessmentStudentRow>[] = [
    {
      id: "name",
      header: "Student Name",
      sortable: true,
      cell: (r) => (
        <Link
          href={ROUTES.schoolAdmin.assessmentDetail(r.kid_id)}
          className="font-medium hover:underline"
        >
          {r.name ?? "-"}
        </Link>
      ),
    },
    { id: "period", header: "Period", cell: (r) => r.period },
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
            onClick={() => setOpenKid(r)}
          >
            <Eye className="size-4" />
          </Button>
          {isSchoolAdmin ? (
            <Button
              variant="soft-success"
              size="icon"
              className="size-8 rounded-chip"
              title="Edit"
              onClick={() => setOpenKid(r)}
            >
              <Pencil className="size-4" />
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="icon"
            className="size-8"
            title="Download PDF"
            render={
              <a
                href={`/api/assessments/download/${r.kid_id}${
                  pdfPeriod ? `?period=${pdfPeriod}` : ""
                }`}
              />
            }
          >
            <Download className="size-4" />
          </Button>
        </div>
      ),
    },
  ];

  const filterControls = (
    <FilterMenu
      values={list.filters}
      defaults={{ period: "", teacher: "all" }}
      onApply={list.applyFilters}
    >
      {(draft, set) => (
        <>
          <FilterField label="Period">
            <FormSelect
              value={draft.period}
              onChange={(v) => set("period", v)}
              options={[
                { value: "", label: "Choose Period" },
                { value: "all", label: "All" },
                ...periods.map((p) => ({ value: p.value, label: p.label })),
              ]}
              className="w-full"
            />
          </FilterField>
          <FilterField label="Staff">
            <FormSelect
              value={draft.teacher}
              onChange={(v) => set("teacher", v)}
              options={[
                { value: "all", label: "All" },
                ...teachers.map((t) => ({
                  value: String(t.id),
                  label: t.name ?? `#${t.id}`,
                })),
              ]}
              className="w-full"
            />
          </FilterField>
        </>
      )}
    </FilterMenu>
  );

  return (
    <>
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.kid_id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        sort={list.sort}
        onToggleSort={list.toggleSort}
        emptyMessage="No students with assessments in this period."
        filters={filterControls}
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search…"
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
      />

      <Dialog
        open={openKid !== null}
        onOpenChange={(o) => !o && setOpenKid(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{openKid?.name ?? "Assessment"}</DialogTitle>
          </DialogHeader>
          {openKid ? (
            <AssessmentDetailView
              kidId={openKid.kid_id}
              onSaved={() => {
                setOpenKid(null);
                void queryClient.invalidateQueries({
                  queryKey: ["assessment-students"],
                });
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
