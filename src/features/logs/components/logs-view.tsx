"use client";

/**
 * Logs — who did what, and when.
 *
 * One list, four columns. It used to be three tabs: system errors with stack
 * traces, an activity table naming Prisma models, and an auth table full of
 * user-agent strings — three technical views of a question the office asks in
 * one plain sentence. What is left is that sentence: **Added a Student**,
 * **Approved an Incident**, **Signed in** — the name of the person who did it
 * and the time it happened.
 *
 * The error log still records itself; it simply is not something an office
 * reads.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  FilterField,
  FilterMenu,
  FormSelect,
  ServerDataTable,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";
import { PageHeader } from "@/shared/ui/page-header";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  auditFilterOptionsAction,
  auditLogDetailAction,
  listAuditLogAction,
} from "../actions";
import type { AuditLogDetail, AuditLogRow } from "../types";

/** The colour a verb reads in — added is green, deleted red, the rest quiet. */
const TONE: Record<string, string> = {
  created: "bg-success-soft text-success-foreground",
  approved: "bg-success-soft text-success-foreground",
  restored: "bg-success-soft text-success-foreground",
  updated: "bg-info-soft text-info-foreground",
  deleted: "bg-danger-soft text-danger-foreground",
  rejected: "bg-danger-soft text-danger-foreground",
  login_failed: "bg-danger-soft text-danger-foreground",
  login: "bg-muted text-muted-foreground",
  logout: "bg-muted text-muted-foreground",
};

type Filters = { action: string; module: string };

export function LogsView() {
  /* The line opened in the side panel. */
  const [openId, setOpenId] = useState<string | null>(null);
  const { data: options } = useQuery({
    queryKey: ["audit-log", "options"],
    queryFn: () => auditFilterOptionsAction(),
  });

  const list = usePaginatedList<AuditLogRow, Filters>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["audit-log"],
    pageSize: 20,
    initialFilters: { action: "", module: "" },
    fetcher: ({ page, pageSize, search, action, module: mod }) =>
      listAuditLogAction({
        page,
        pageSize,
        search,
        action: action || undefined,
        module: mod || undefined,
      }),
  });

  const columns: DataColumn<AuditLogRow>[] = [
    {
      id: "module",
      header: "Module",
      cell: (row) => (
        <span>
          <span className="font-medium">{row.module}</span>
          {row.record_id != null ? (
            <span className="ml-1.5 text-muted-foreground">
              #{row.record_id}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: "action",
      header: "Action",
      cell: (row) => (
        <span
          className={cn(
            "inline-flex rounded-chip px-2.5 py-1 text-[12px] font-bold",
            TONE[row.action] ?? "bg-muted text-muted-foreground",
          )}
        >
          {row.action_label}
        </span>
      ),
    },
    {
      id: "details",
      header: "Details",
      cell: (row) =>
        row.details ? (
          <span className="text-sm">{row.details}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    { id: "by", header: "By", cell: (row) => row.by },
    {
      id: "when",
      header: "When",
      cell: (row) => (row.when ? formatDateTime(row.when) : "—"),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Logs" description="Who did what, and when." />

      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(row) => row.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="Nothing recorded yet."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search by person, module or action…"
        filters={
          <FilterMenu
            values={list.filters}
            defaults={{ action: "", module: "" }}
            onApply={list.applyFilters}
          >
            {(draft, set) => (
              <>
                <FilterField label="Action">
                  <FormSelect
                    value={draft.action}
                    onChange={(v) => set("action", v)}
                    options={[
                      { value: "", label: "Anything" },
                      ...(options?.actions ?? []),
                    ]}
                    placeholder="Anything"
                    className="w-full"
                  />
                </FilterField>
                <FilterField label="Module">
                  <FormSelect
                    value={draft.module}
                    onChange={(v) => set("module", v)}
                    options={[
                      { value: "", label: "Everything" },
                      ...(options?.modules ?? []),
                    ]}
                    placeholder="Everything"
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
        onRowClick={(row) => setOpenId(row.id)}
      />

      {openId ? (
        <LogDetailDialog id={openId} onClose={() => setOpenId(null)} />
      ) : null}
    </div>
  );
}

/** A masked value reads as a word, not as three dots someone might misread. */
function Cell({ value }: { value: string | null | undefined }) {
  if (value === undefined)
    return <span className="text-muted-foreground">—</span>;
  if (value === null || value === "")
    return <span className="text-muted-foreground">empty</span>;
  if (value === "•••")
    return (
      <span
        className="text-muted-foreground"
        title="Health or personal detail — not kept in the log"
      >
        ••• hidden
      </span>
    );
  return <span className="break-all">{value}</span>;
}

/**
 * One audit line, opened: what changed, the record before and after, and the
 * line as stored. Health and personal details read "••• hidden" — the log
 * notes that they changed, never what they say.
 */
function LogDetailDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const [showAll, setShowAll] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const { data, isPending } = useQuery({
    queryKey: ["audit-log", "detail", id],
    queryFn: () => auditLogDetailAction(id),
  });
  const detail: AuditLogDetail | null | undefined = data;

  const allKeys = detail
    ? [
        ...new Set([
          ...Object.keys(detail.before ?? {}),
          ...Object.keys(detail.after ?? {}),
        ]),
      ].sort()
    : [];
  const changed = new Set(detail?.fields.map((f) => f.field) ?? []);
  const otherEntries = Object.entries(detail?.other ?? {}).filter(
    ([, value]) => value !== null && value !== undefined && value !== "",
  );

  return (
    <Dialog open onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent className="sm:max-w-[760px] data-[side=right]:sm:max-w-[760px]">
        <DialogHeader>
          <DialogTitle>
            {detail
              ? `${detail.module}${detail.record_id != null ? ` #${detail.record_id}` : ""} · ${detail.action_label}`
              : "Log entry"}
          </DialogTitle>
        </DialogHeader>

        {isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : !detail ? (
          <p className="text-sm text-muted-foreground">
            We could not open this entry. It may have been removed, or you may
            not have access to the log.
          </p>
        ) : (
          <div className="space-y-5 text-sm">
            <p className="text-muted-foreground">
              {detail.by} · {detail.when ? formatDateTime(detail.when) : "—"}
            </p>

            {otherEntries.length > 0 ? (
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
                {otherEntries.map(([key, value]) => (
                  <div key={key} className="contents">
                    <dt className="text-muted-foreground capitalize">
                      {key.replace(/_/g, " ")}
                    </dt>
                    <dd className="break-all">
                      {Array.isArray(value) ? value.join(", ") : String(value)}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}

            <section className="space-y-2">
              <h3 className="font-semibold">What changed</h3>
              {detail.fields.length === 0 ? (
                <p className="text-muted-foreground">
                  This entry did not record which fields changed.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full">
                    <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Field</th>
                        <th className="px-3 py-2 font-medium">Before</th>
                        <th className="px-3 py-2 font-medium">After</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.fields.map((change, index) => {
                        const kept = "from" in change || "to" in change;
                        return (
                          <tr
                            key={`${change.field}-${index}`}
                            className="border-t"
                          >
                            <td className="px-3 py-2 font-medium">
                              {change.label}
                            </td>
                            <td className="px-3 py-2">
                              <Cell value={kept ? change.from : "•••"} />
                            </td>
                            <td className="px-3 py-2">
                              <Cell value={kept ? change.to : "•••"} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {allKeys.length > 0 ? (
              <section className="space-y-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowAll((value) => !value)}
                >
                  {showAll ? "Hide the whole record" : "Show the whole record"}
                </Button>
                {showAll ? (
                  <div className="overflow-x-auto rounded-md border">
                    <table className="w-full">
                      <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 font-medium">Field</th>
                          <th className="px-3 py-2 font-medium">Before</th>
                          <th className="px-3 py-2 font-medium">After</th>
                        </tr>
                      </thead>
                      <tbody>
                        {allKeys.map((key) => (
                          <tr
                            key={key}
                            className={cn(
                              "border-t",
                              changed.has(key) && "bg-amber-50",
                            )}
                          >
                            <td className="px-3 py-2 font-medium">
                              {key.replace(/_/g, " ")}
                            </td>
                            <td className="px-3 py-2">
                              <Cell
                                value={
                                  detail.before ? detail.before[key] : undefined
                                }
                              />
                            </td>
                            <td className="px-3 py-2">
                              <Cell
                                value={
                                  detail.after ? detail.after[key] : undefined
                                }
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </section>
            ) : null}

            {detail.raw ? (
              <section className="space-y-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowRaw((value) => !value)}
                >
                  {showRaw ? "Hide raw JSON" : "Show raw JSON"}
                </Button>
                {showRaw ? (
                  <pre className="max-h-80 overflow-auto rounded-md border bg-muted/30 p-3 text-xs">
                    {detail.raw}
                  </pre>
                ) : null}
              </section>
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
