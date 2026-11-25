"use client";

/**
 * Parents list — mirrors the legacy `ParentController` DataTable (CLAUDE.md §4) on the
 * shared ServerDataTable. Columns: Sr No. · Parent Name · Contact Number · Student Name ·
 * Action (View). Search only (no filters); view-only (no add/edit/delete), per legacy.
 */
import Link from "next/link";
import { Eye } from "lucide-react";

import { ROUTES } from "@/config/routes";
import type { ExportDataset } from "@/lib/export";
import { formatPhone } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  ServerDataTable,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import { exportParentsAction, listParentsAction } from "../actions";
import type { ParentListItem } from "../types";

export function ParentsTable() {
  const list = usePaginatedList<ParentListItem, Record<string, never>>({
    queryKey: ["parents"],
    pageSize: 20,
    /* The order the app opens this list in. */
    initialSort: { sortBy: "name", sortDir: "asc" },
    initialFilters: {},
    fetcher: ({ page, pageSize, search, sortBy, sortDir }) =>
      listParentsAction({ page, pageSize, search, sortBy, sortDir }),
  });

  const exportData = async (): Promise<ExportDataset> => {
    const items = await exportParentsAction({
      search: list.searchInput || undefined,
    });
    return {
      filename: "parents",
      title: "Parents",
      headers: ["Sr No.", "Parent Name", "Contact Number", "Student Name"],
      rows: items.map((p, i) => [
        i + 1,
        p.name,
        formatPhone(p.phone_number),
        p.student_name,
      ]),
    };
  };

  const columns: DataColumn<ParentListItem>[] = [
    {
      id: "sr",
      header: "Sr No.",
      cell: (_row, index) => index + 1,
      headerClassName: "w-14",
    },
    {
      id: "name",
      header: "Parent Name",
      sortable: true,
      cell: (p) => (
        <Link
          href={ROUTES.schoolAdmin.parentDetail(p.id)}
          className="font-medium hover:underline"
        >
          {p.name ?? "—"}
        </Link>
      ),
    },
    {
      id: "phone",
      header: "Contact Number",
      sortable: true,
      sortKey: "phone_number",
      cell: (p) => formatPhone(p.phone_number),
    },
    {
      id: "student",
      header: "Student Name",
      cell: (p) =>
        p.student_id ? (
          <Link
            href={ROUTES.schoolAdmin.studentDetail(p.student_id)}
            className="hover:underline"
          >
            {p.student_name ?? "—"}
          </Link>
        ) : (
          (p.student_name ?? "—")
        ),
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (p) => (
        <div className="flex items-center justify-end">
          <Button
            variant="soft-info"
            size="icon"
            className="size-8 rounded-chip"
            title="View"
            render={<Link href={ROUTES.schoolAdmin.parentDetail(p.id)} />}
          >
            <Eye className="size-4" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <ServerDataTable
      columns={columns}
      rows={list.rows}
      rowKey={(p) => p.id}
      isFetching={list.isFetching}
      isError={list.isError}
      onRetry={list.retry}
      emptyMessage="No parents found."
      sort={list.sort}
      onToggleSort={list.toggleSort}
      searchValue={list.searchInput}
      onSearchChange={list.setSearchInput}
      searchPlaceholder="Search Parents…"
      page={list.page}
      totalPages={list.totalPages}
      total={list.total}
      indexOffset={(list.page - 1) * list.pageSize}
      onPageChange={list.goToPage}
      pageSize={list.pageSize}
      onPageSizeChange={list.setPageSize}
      exportData={exportData}
    />
  );
}
