"use client";

/**
 * Jobs list (legacy `VacancyController@index` DataTable). Columns: Sr No. · Title · Location ·
 * Contract · Applicants · Action [View · Edit · Delete]. "Post a Job" opens the create form.
 */
import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, Pencil, Plus, Trash2, Users } from "lucide-react";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { useCan } from "@/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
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
  ServerDataTable,
  useOnce,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { deleteVacancyAction, listVacanciesAction } from "../actions";
import type { VacancyListItem } from "../types";
import { VacancyForm } from "./vacancy-form";

const JOBS_KEY = ["vacancies"];

export function VacanciesTable() {
  /* Posting, changing and removing jobs is Write on Jobs for a written role. */
  const canWrite = useCan("jobs", "write") ?? true;
  /* Deleting is Admin on Jobs & candidates for a written role. */
  const canDelete = useCan("jobs", "admin") ?? true;
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [toDelete, setToDelete] = useState<VacancyListItem | null>(null);

  const list = usePaginatedList<VacancyListItem, Record<string, never>>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: JOBS_KEY,
    pageSize: 20,
    initialFilters: {},
    fetcher: ({ page, pageSize, search, sortBy, sortDir }) =>
      listVacanciesAction({ page, pageSize, search, sortBy, sortDir }),
  });

  const [onConfirmDelete, isDeleting] = useOnce(async () => {
    if (!toDelete) return;
    const res = await deleteVacancyAction(toDelete.id);
    if (res.ok) {
      toast.success("Job deleted.");
      await queryClient.invalidateQueries({ queryKey: JOBS_KEY });
    } else {
      toast.error(res.error);
    }
    setToDelete(null);
  });

  const columns: DataColumn<VacancyListItem>[] = [
    {
      id: "title",
      header: "Title",
      sortable: true,
      cell: (r) => <span className="font-medium">{r.title ?? "—"}</span>,
    },
    {
      id: "location",
      header: "Location",
      sortable: true,
      cell: (r) => r.location || "—",
    },
    {
      id: "contract",
      header: "Contract",
      sortable: true,
      cell: (r) => r.contract || "—",
    },
    {
      id: "schedule",
      header: "Job Schedule",
      cell: (r) => r.schedule_info || "—",
    },
    {
      id: "pay",
      header: "Job Pay",
      cell: (r) => r.pay_info || "—",
    },
    {
      id: "expected_hours",
      header: "Job Expected Hours",
      cell: (r) => r.expected_hours_info || "—",
    },
    {
      id: "applicants",
      header: "Applicants",
      cell: (r) => (
        <Badge variant="secondary">
          <Users className="size-3" /> {r.candidate_count}
        </Badge>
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
            render={<Link href={ROUTES.schoolAdmin.jobDetail(r.id)} />}
          >
            <Eye className="size-4" />
          </Button>
          {canWrite ? (
            <>
              <Button
                variant="soft-success"
                size="icon"
                className="size-8 rounded-chip"
                title="Edit"
                render={<Link href={ROUTES.schoolAdmin.jobEdit(r.id)} />}
              >
                <Pencil className="size-4" />
              </Button>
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
            </>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <ServerDataTable
        /* On the toolbar with the search, like every other list's own
           action — a button on a line of its own said nothing the toolbar
           could not. */
        headerActions={
          canDelete ? (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> Post a Job
            </Button>
          ) : undefined
        }
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No jobs posted yet."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search jobs…"
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
        sort={list.sort}
        onToggleSort={list.toggleSort}
      />

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Post a Job</DialogTitle>
            <DialogDescription>
              Add a new opening to the job board.
            </DialogDescription>
          </DialogHeader>
          <VacancyForm
            mode="create"
            onCancel={() => setCreating(false)}
            onSuccess={async () => {
              setCreating(false);
              await queryClient.invalidateQueries({ queryKey: JOBS_KEY });
            }}
          />
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>Delete job?</ConfirmDialogTitle>
            <ConfirmDialogDescription>
              <strong>{toDelete?.title}</strong> comes off the job board and
              stops taking applications. The ones already in are kept.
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
