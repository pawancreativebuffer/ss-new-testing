"use client";

/**
 * Candidates list (legacy `CandidateController@index` + `VacancyController@show`'s candidate
 * table). Columns: Sr No. · Name · Email · Phone · Position · Applied · Action [View · Résumé ·
 * Delete]. Pass `jobId` to scope to one job's applicants.
 */
import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, Paperclip, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { formatDate, formatPhone } from "@/lib/format";
import { useCan } from "@/providers/auth-provider";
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
import { Input } from "@/components/ui/input";
import {
  ServerDataTable,
  useOnce,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import { deleteCandidateAction, listCandidatesAction } from "../actions";
import type { CandidateListItem } from "../types";

export function CandidatesTable({
  jobId,
  layout = "table",
}: {
  jobId?: number;
  /**
   * "cards" for a panel.
   *
   * A job opens beside its list, and a six-column table in a 450px panel puts
   * half of every application behind a scrollbar. The page keeps the table.
   */
  layout?: "table" | "cards";
}) {
  /* Removing an application is Write on Jobs for a written role. */
  const canWrite = useCan("jobs", "write") ?? true;
  /* Deleting is Admin on Jobs & candidates for a written role. */
  const canDelete = useCan("jobs", "admin") ?? true;
  const queryClient = useQueryClient();
  const queryKey = ["candidates", jobId ?? "all"];
  const [toDelete, setToDelete] = useState<CandidateListItem | null>(null);

  const list = usePaginatedList<CandidateListItem, Record<string, never>>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey,
    pageSize: 20,
    initialFilters: {},
    fetcher: ({ page, pageSize, search, sortBy, sortDir }) =>
      listCandidatesAction({
        page,
        pageSize,
        search,
        sortBy,
        sortDir,
        job_id: jobId,
      }),
  });

  const [onConfirmDelete, isDeleting] = useOnce(async () => {
    if (!toDelete) return;
    const res = await deleteCandidateAction(toDelete.id);
    if (!res.ok) {
      /* The candidate is still on the list, so the question still stands. */
      toast.error(res.error);
      return;
    }
    toast.success("Candidate removed.");
    setToDelete(null);
    await queryClient.invalidateQueries({ queryKey });
  });

  const columns: DataColumn<CandidateListItem>[] = [
    {
      id: "name",
      header: "Name",
      sortable: true,
      cell: (r) => <span className="font-medium">{r.name ?? "—"}</span>,
    },
    {
      id: "email",
      header: "Email",
      sortable: true,
      cell: (r) => r.email || "—",
    },
    {
      id: "phone",
      header: "Phone",
      sortable: true,
      cell: (r) => formatPhone(r.phone),
    },
    {
      id: "position",
      header: "Position",
      sortable: true,
      cell: (r) => r.position || "—",
    },
    {
      id: "applied",
      header: "Applied",
      sortable: true,
      sortKey: "created_at",
      cell: (r) => (r.created_at ? formatDate(r.created_at) : "—"),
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
            render={<Link href={ROUTES.schoolAdmin.candidateDetail(r.id)} />}
          >
            <Eye className="size-4" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="size-8"
            title={r.resume_url ? "Résumé" : "No résumé attached"}
            disabled={!r.resume_url}
            {...(r.resume_url
              ? {
                  render: (
                    <a href={r.resume_url} target="_blank" rel="noreferrer" />
                  ),
                }
              : {})}
          >
            <Paperclip className="size-4" />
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
        </div>
      ),
    },
  ];

  const confirmDelete = (
    <Dialog
      open={toDelete !== null}
      onOpenChange={(o) => !o && setToDelete(null)}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove candidate?</DialogTitle>
          <DialogDescription>
            <strong>{toDelete?.name}</strong>&apos;s application comes off the
            list. Their résumé is kept on file.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button
            variant="destructive"
            onClick={onConfirmDelete}
            disabled={isDeleting}
          >
            {isDeleting ? "Removing…" : "Remove"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  if (layout === "cards") {
    return (
      <div className="space-y-4">
        <div className="relative [&_input]:h-10">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={list.searchInput}
            onChange={(e) => list.setSearchInput(e.target.value)}
            placeholder="Search candidates…"
            className="pl-9"
          />
        </div>

        {list.rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {list.isFetching ? "Loading…" : "No applications yet."}
          </p>
        ) : (
          <ul className="space-y-2.5">
            {list.rows.map((r) => (
              <li
                key={r.id}
                className="rounded-control border border-border px-3.5 py-3"
              >
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">
                      {r.name ?? "—"}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {r.position || "—"}
                      {r.created_at ? ` · ${formatDate(r.created_at)}` : ""}
                    </p>
                    <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                      {[r.email, r.phone ? formatPhone(r.phone) : null]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="soft-info"
                      size="icon"
                      className="size-8 rounded-chip"
                      title="View"
                      render={
                        <Link href={ROUTES.schoolAdmin.candidateDetail(r.id)} />
                      }
                    >
                      <Eye className="size-4" />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      className="size-8"
                      title={r.resume_url ? "Résumé" : "No résumé attached"}
                      disabled={!r.resume_url}
                      {...(r.resume_url
                        ? {
                            render: (
                              <a
                                href={r.resume_url}
                                target="_blank"
                                rel="noreferrer"
                              />
                            ),
                          }
                        : {})}
                    >
                      <Paperclip className="size-4" />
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
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {list.totalPages > 1 ? (
          <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
            <Button
              variant="outline"
              size="sm"
              disabled={list.page <= 1 || list.isFetching}
              onClick={() => list.goToPage(Math.max(1, list.page - 1))}
            >
              Prev
            </Button>
            <span>
              Page {list.page} of {list.totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={list.page >= list.totalPages || list.isFetching}
              onClick={() => list.goToPage(list.page + 1)}
            >
              Next
            </Button>
          </div>
        ) : null}

        {confirmDelete}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No applications yet."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search candidates…"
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

      {confirmDelete}
    </div>
  );
}
