"use client";

/**
 * Website Donations / "All Donators" (legacy `FundraisingController@getWebsiteDonation`).
 * A "Total Donations" card over a server-paginated table: Email · Donation ·
 * Dedicatee's Name · Recipient Email · Donation Date · Donation Type · Action (invoice PDF).
 */
import Link from "next/link";
import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  ServerDataTable,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import { listWebsiteDonationsAction } from "../actions";
import type { WebsiteDonationItem } from "../types";

function formatDate(iso: string | null): string {
  if (!iso) return "N/A";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
}

export function WebsiteDonationsTable({ total }: { total: number }) {
  const list = usePaginatedList<WebsiteDonationItem, Record<string, never>>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["fundraising", "website-donations"],
    pageSize: 20,
    initialFilters: {},
    fetcher: ({ page, pageSize, search, sortBy, sortDir }) =>
      listWebsiteDonationsAction({ page, pageSize, search, sortBy, sortDir }),
  });

  const columns: DataColumn<WebsiteDonationItem>[] = [
    {
      id: "email",
      header: "Email",
      sortable: true,
      cell: (r) => r.email || "—",
    },
    {
      id: "amount",
      header: "Donation",
      sortable: true,
      cell: (r) => (r.amount != null ? `$${r.amount}` : "N/A"),
    },
    {
      id: "dedicatees_name",
      header: "Dedicatee's Name",
      cell: (r) => r.dedicatees_name || "—",
    },
    {
      id: "recipient_email",
      header: "Recipient Email",
      sortable: true,
      cell: (r) => r.recipient_email || "—",
    },
    {
      id: "created_at",
      header: "Donation Date",
      sortable: true,
      cell: (r) => formatDate(r.created_at),
    },
    {
      id: "donate_type",
      header: "Donation Type",
      sortable: true,
      cell: (r) => r.donate_type || "—",
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (r) => (
        <div className="flex items-center justify-end">
          <Button
            variant="outline"
            size="icon"
            className="size-8"
            title="Download invoice"
            render={
              <Link
                href={`/api/fundraising/website-donations/${r.id}/invoice`}
                target="_blank"
                rel="noopener noreferrer"
              />
            }
          >
            <Download className="size-4" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card className="max-w-sm">
        <CardContent className="flex items-center gap-4 py-4">
          <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <span className="text-2xl font-semibold">$</span>
          </div>
          <div>
            <div className="text-sm text-muted-foreground">Total Donations</div>
            <div className="text-3xl font-bold">${Math.round(total)}</div>
          </div>
        </CardContent>
      </Card>

      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No donations yet."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search donors…"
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
    </div>
  );
}
