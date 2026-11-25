"use client";

/**
 * Documents list for one `type` (0 = Documents, 1 = Forms & Requests) — mirrors the legacy
 * `DocumentsController` DataTable (CLAUDE.md §6): Sr No. · File · Size · Audience · Signed ·
 * Created · Action (Download · Approval List · Delete). The office can add, view the
 * approval list, and delete.
 */
import { useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { Download, Plus, UserCheck, Users } from "lucide-react";

import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FilterField,
  FilterMenu,
  FormSelect,
  ServerDataTable,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import { listDocumentsAction } from "../actions";
import { DOCUMENT_SORT_OPTIONS, type DocumentListItem } from "../types";

// Lazy-loaded modal: shipped in its own client chunk, fetched on demand instead of in the parent's bundle.
const ApprovalListDialog = dynamic(() =>
  import("./approval-list-dialog").then((m) => m.ApprovalListDialog),
);
// Lazy-loaded modal: shipped in its own client chunk, fetched on demand instead of in the parent's bundle.
const DocumentFormDialog = dynamic(() =>
  import("./document-form-dialog").then((m) => m.DocumentFormDialog),
);

/** Legacy `orderBy` as a string ("" = default). `type` alias so it satisfies `Record`. */
type DocumentFilters = {
  orderBy: string;
  signed: string;
  from: string;
  to: string;
};

/** Display the stored attachment path as a friendly basename. */
function basename(path: string | null): string {
  if (!path) return "N/A";
  const parts = path.split("/");
  return parts[parts.length - 1] ?? path;
}

/** Whether anybody has signed — the app's own three. */
const SIGNED_STATES = [
  { value: "", label: "Any" },
  { value: "0", label: "Not signed" },
  { value: "1", label: "Signed" },
];

export function DocumentsTable({
  type,
  tabs,
}: {
  type: number;
  /** The two lists, at the left of the toolbar. */
  tabs?: ReactNode;
}) {
  const { user } = useAuth();
  /*
   * The approval list is the office's — both halves of it.
   *
   * It was a School Admin's alone, so an Admin who uploaded a form for staff
   * or for a family had no way to see who had returned it. The server has
   * always answered this to the whole office, and the app asks the same two
   * roles, so the button was the only thing holding it back.
   */
  const isOffice =
    useCan("documents", "admin") ?? OFFICE_ROLES.includes(user?.role as Role);
  /* A teacher sends these too, to the children in their own rooms — the dialog
     offers them nobody else, and the server refuses anybody else. */
  const canSend =
    useCan("documents", "write") ?? (isOffice || user?.role === ROLE.TEACHER);
  const label = type === 1 ? "Form & Request" : "Document";

  const [showCreate, setShowCreate] = useState(false);
  const [approvalFor, setApprovalFor] = useState<number | null>(null);

  const list = usePaginatedList<DocumentListItem, DocumentFilters>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["documents", type],
    pageSize: 20,
    initialFilters: { orderBy: "", signed: "", from: "", to: "" },
    fetcher: ({
      page,
      pageSize,
      search,
      sortBy,
      sortDir,
      orderBy,
      signed,
      from,
      to,
    }) =>
      listDocumentsAction({
        page,
        pageSize,
        search,
        sortBy,
        sortDir,
        type,
        orderBy: orderBy ? Number(orderBy) : undefined,
        signed: signed === "" ? undefined : Number(signed),
        start_date: from || undefined,
        end_date: to || undefined,
      }),
  });

  const columns: DataColumn<DocumentListItem>[] = [
    {
      id: "file",
      header: "File",
      cell: (d) =>
        d.attachment_url ? (
          <a
            href={d.attachment_url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-primary hover:underline"
          >
            {basename(d.attachment)}
          </a>
        ) : (
          basename(d.attachment)
        ),
    },
    {
      /* Who it is for — the app puts this on every card, because two children
         mean two forms that otherwise look identical. A named child wins over
         the audience it was sent to. */
      id: "for",
      header: "For",
      cell: (d) => (
        <span className="inline-flex items-center gap-1.5 rounded-chip border border-border px-2.5 py-1 text-xs font-semibold">
          <Users className="size-3.5 text-muted-foreground" />
          {d.student_name ?? d.audience ?? "—"}
        </span>
      ),
    },
    {
      id: "datetime",
      header: type === 1 ? "Datetime" : "Date",
      sortable: true,
      sortKey: "created_at",
      cell: (d) => d.created_at ?? "N/A",
    },
    {
      id: "size",
      header: "Size",
      cell: (d) => d.attachment_size ?? "N/A",
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (d) => (
        <div className="flex items-center justify-end gap-1">
          {d.attachment_url ? (
            <Button
              variant="outline"
              size="icon"
              className="size-8"
              title="Download"
              render={
                <a
                  href={d.attachment_url}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
            >
              <Download className="size-4" />
            </Button>
          ) : null}
          {isOffice ? (
            <Button
              variant="outline"
              size="icon"
              className="size-8"
              title="Approval list"
              onClick={() => setApprovalFor(d.id)}
            >
              <UserCheck className="size-4" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <ServerDataTable
        leading={tabs}
        columns={columns}
        rows={list.rows}
        rowKey={(d) => d.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage={`No ${label.toLowerCase()}s found.`}
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search files…"
        filters={
          <FilterMenu
            values={list.filters}
            defaults={{ orderBy: "", signed: "", from: "", to: "" }}
            onApply={list.applyFilters}
          >
            {(draft, set) => (
              <>
                <FilterField label="Signatures">
                  <FormSelect
                    value={draft.signed}
                    onChange={(v) => set("signed", v)}
                    options={SIGNED_STATES}
                    placeholder="Any"
                    className="w-full"
                  />
                </FilterField>
                <FilterField label="Sort">
                  <FormSelect
                    value={draft.orderBy}
                    onChange={(v) => set("orderBy", v)}
                    options={DOCUMENT_SORT_OPTIONS}
                    placeholder="Newest first"
                    className="w-full"
                  />
                </FilterField>
                <div className="grid grid-cols-2 gap-2">
                  <FilterField label="From" htmlFor="doc-from">
                    <Input
                      id="doc-from"
                      type="date"
                      value={draft.from}
                      onChange={(e) => set("from", e.target.value)}
                    />
                  </FilterField>
                  <FilterField label="To" htmlFor="doc-to">
                    <Input
                      id="doc-to"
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
        sort={list.sort}
        onToggleSort={list.toggleSort}
        headerActions={
          canSend ? (
            <Button onClick={() => setShowCreate(true)}>
              <Plus className="size-4" /> Add {label}
            </Button>
          ) : null
        }
      />

      <DocumentFormDialog
        type={type}
        open={showCreate}
        onOpenChange={setShowCreate}
      />

      <ApprovalListDialog
        documentId={approvalFor}
        open={approvalFor !== null}
        onOpenChange={(open) => !open && setApprovalFor(null)}
      />
    </div>
  );
}
