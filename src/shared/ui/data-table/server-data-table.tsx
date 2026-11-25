"use client";

/**
 * Presentational, server-paginated data table — the single list surface for every feature
 * (replaces the legacy yajra DataTables, CLAUDE.md §7). Owns the toolbar (optional filter
 * slot + "Show N entries" length menu + search box), the table body (declarative
 * `DataColumn`), and the footer (page-size "Show N entries" selector + "Showing X to Y of Z
 * entries" summary + pager). Pairs with `usePaginatedList`.
 */
import { useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
} from "lucide-react";
import { toast } from "sonner";

import {
  downloadCsvDataset,
  downloadPdf,
  type ExportDataset,
} from "@/lib/export";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { FormSelect } from "../form-select";
import type { SortState } from "./use-paginated-list";

export interface DataColumn<T> {
  id: string;
  header: ReactNode;
  /** `index` is the absolute row number (offset by the current page) — for "Sr No.". */
  cell: (row: T, index: number) => ReactNode;
  headerClassName?: string;
  cellClassName?: string;
  /**
   * Enables server-side sorting on this column. The header becomes a clickable
   * asc/desc toggle with an indicator. Leave off for computed / action / checkbox
   * columns that don't map to a sortable database column.
   */
  sortable?: boolean;
  /** Sort key sent to the server (defaults to `id`). */
  sortKey?: string;
}

/* Twenty first, because that is a page in the app — the same list should not
   be half as long on one device as on the other. */
const DEFAULT_PAGE_SIZES = [20, 50, 100];

interface ServerDataTableProps<T> {
  columns: DataColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  /** Makes rows clickable (cursor + hover), e.g. to open a detail/chat. */
  onRowClick?: (row: T) => void;
  isFetching?: boolean;
  emptyMessage?: string;
  /**
   * The fetch failed — the list is not empty, it is unknown. Say so instead of
   * "No records found.", which the office reads as the records being gone.
   */
  isError?: boolean;
  /** Fetch it again — the button the error state offers. */
  onRetry?: () => void;

  // Toolbar — omit `onSearchChange` to hide the search box (legacy tables with `searching: false`).
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  /** Sits at the very left of the toolbar, before the search — a tab strip, say. */
  leading?: ReactNode;
  /** Optional heading rendered immediately before the search box (e.g. "Search"). */
  /** Extra filter controls (e.g. Diagnosis / Gender selects) rendered inline on the left. */
  filters?: ReactNode;
  /** Action buttons (e.g. "Add New") rendered inline after Search + Export (right). */
  headerActions?: ReactNode;

  // Pagination
  page: number;
  totalPages: number;
  total: number;
  /** Index of the first row on this page (for "Sr No." + the entries footer). */
  indexOffset?: number;
  onPageChange: (page: number) => void;
  pageSize: number;
  onPageSizeChange: (size: number) => void;
  pageSizeOptions?: number[];
  /**
   * When provided, renders an "Export" menu (PDF / CSV). Returns the rows to export
   * (typically all matching rows, fetched without pagination).
   */
  exportData?: () => Promise<ExportDataset> | ExportDataset;

  // Sorting (server-side). When both are provided, columns flagged `sortable`
  // render clickable asc/desc headers with an indicator.
  sort?: SortState | null;
  onToggleSort?: (sortKey: string) => void;

  /** Optional summary row rendered between the table and the pager (e.g. a totals line). */
  summary?: ReactNode;
}

export function ServerDataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  isFetching = false,
  emptyMessage = "No records found.",
  isError = false,
  onRetry,
  searchValue,
  onSearchChange,
  searchPlaceholder = "Search…",
  leading,
  filters,
  headerActions,
  page,
  totalPages,
  total,
  indexOffset = 0,
  onPageChange,
  pageSize,
  onPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZES,
  exportData,
  sort,
  onToggleSort,
  summary,
}: ServerDataTableProps<T>) {
  /* The pager and the summary never disagree with the answer that came back:
     a page past the end used to count rows that were not there ("Showing 161
     to 160 of 159 entries"). */
  const lastPage = Math.max(1, totalPages);
  const currentPage = Math.min(Math.max(1, page), lastPage);
  const from = total === 0 ? 0 : Math.min(indexOffset + 1, total);
  const to = Math.min(indexOffset + rows.length, total);
  /* Rows already on screen are worth more than an error wall, so the failure
     only takes over the table when there is nothing to show. */
  const showError = isError && rows.length === 0;
  const [isExporting, setIsExporting] = useState(false);

  const sizeOptions = pageSizeOptions.map((n) => ({
    value: String(n),
    label: String(n),
  }));

  const runExport = async (kind: "pdf" | "csv") => {
    if (!exportData) return;
    setIsExporting(true);
    try {
      const dataset = await exportData();
      if (kind === "pdf") await downloadPdf(dataset);
      else downloadCsvDataset(dataset);
    } catch {
      /* An export that fell over used to re-enable the button and say nothing:
         the user pressed it again and waited for a file that was never
         coming. */
      toast.error(
        "The export did not finish. Please try again — if the list is very long, a smaller page size helps.",
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-5 rounded-card-lg border border-border/70 bg-card p-4 shadow-card sm:p-5">
      {/* Toolbar, the same on every table: Search on the left · filters,
          Export and Add New on the right. Searching is the first thing anyone
          does to a list, so it sits where reading starts. Page size lives in
          the footer next to the pager. */}
      {/*
        One height across the whole row.

        The toolbar takes controls from three different components — a select, an
        input, a button, and whatever a screen adds beside them — and each came
        with its own idea of how tall it should be, so the row read as a set of
        mismatched boxes. The row states the height once, here, and everything
        standing in it obeys.
      */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between [&_[data-slot=select-trigger]]:h-10 [&_button]:h-10 [&_input]:h-10">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          {leading}
          {onSearchChange ? (
            <div className="flex items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchValue}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="pl-9"
                />
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {filters}
          {exportData ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="outline" disabled={isExporting} />}
              >
                <Download className="size-4" /> Export
                <ChevronDown className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => runExport("pdf")}>
                  PDF
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => runExport("csv")}>
                  CSV
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          {headerActions}
        </div>
      </div>

      {/* The table is as tall as its rows; the page is what scrolls.
          It used to cap its own height and scroll inside itself, which put a
          second scrollbar inside a page that already had one — two things to
          drag to reach the bottom of one list. Sideways it still scrolls, for a
          table wider than the screen. */}
      <Table containerClassName="overflow-x-auto rounded-chip border border-border">
        <TableHeader>
          {/*
            A solid header, because it stays put while the rows run under it.
            At half opacity the row underneath showed straight through the
            column names — two lines of text on top of each other.
          */}
          <TableRow className="border-b border-border-strong bg-[color-mix(in_oklch,var(--muted),var(--foreground)_3%)] hover:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_3%)] [&_th]:text-foreground">
            {columns.map((column) => {
              const canSort = Boolean(column.sortable && onToggleSort);
              const sortKey = column.sortKey ?? column.id;
              const active = canSort && sort?.sortBy === sortKey;
              return (
                <TableHead
                  key={column.id}
                  aria-sort={
                    active
                      ? sort?.sortDir === "asc"
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                  className={cn(
                    "text-xs font-semibold tracking-wide text-muted-foreground uppercase",
                    column.headerClassName,
                  )}
                >
                  {canSort ? (
                    <button
                      type="button"
                      onClick={() => onToggleSort?.(sortKey)}
                      className={cn(
                        "-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 uppercase transition-colors select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        active && "text-foreground",
                      )}
                    >
                      {column.header}
                      {active ? (
                        sort?.sortDir === "asc" ? (
                          <ArrowUp className="size-3.5" />
                        ) : (
                          <ArrowDown className="size-3.5" />
                        )
                      ) : (
                        <ArrowUpDown className="size-3.5 opacity-40" />
                      )}
                    </button>
                  ) : (
                    column.header
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {showError ? (
            <TableRow>
              <TableCell colSpan={columns.length} className="h-24 text-center">
                <p className="text-sm font-semibold">
                  We could not load this list.
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Nothing has been lost — the request did not come back.
                </p>
                {onRetry ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    onClick={onRetry}
                    disabled={isFetching}
                  >
                    {isFetching ? "Trying…" : "Try again"}
                  </Button>
                ) : null}
              </TableCell>
            </TableRow>
          ) : rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={columns.length}
                className="h-24 text-center text-muted-foreground"
              >
                {isFetching ? "Loading…" : emptyMessage}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row, i) => (
              <TableRow
                key={rowKey(row)}
                className={
                  onRowClick
                    ? /* A whisper of grey, not a wash of brand pink: a row is
                         being pointed at, not selected. */
                      "cursor-pointer transition-colors hover:bg-muted/40"
                    : "transition-colors hover:bg-muted/40"
                }
                onClick={onRowClick ? () => onRowClick(row) : undefined}
              >
                {columns.map((column) => (
                  <TableCell key={column.id} className={column.cellClassName}>
                    {column.cell(row, indexOffset + i)}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      {summary != null ? (
        <div className="border-t pt-3 text-sm font-semibold">{summary}</div>
      ) : null}

      {/* Footer: page-size selector + entries summary (left) · pager (right).
          In the page's own ink — at muted grey the row read as switched off. */}
      <div className="flex flex-col gap-3 text-sm text-foreground sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex items-center gap-1.5">
            <span>Show</span>
            <FormSelect
              value={String(pageSize)}
              onChange={(v) => onPageSizeChange(Number(v))}
              options={sizeOptions}
              className="w-18"
            />
            <span>entries</span>
          </div>
          <span>
            Showing {from} to {to} of {total} entries
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={currentPage <= 1 || isFetching}
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          >
            <ChevronLeft className="size-4" /> Prev
          </Button>
          <span>
            Page {currentPage} of {lastPage}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={currentPage >= lastPage || isFetching}
            onClick={() => onPageChange(currentPage + 1)}
          >
            Next <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
