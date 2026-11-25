"use client";

/**
 * Students-media index (legacy `MediaController::index`): the "Student List" — each active
 * student with their total media count, plus per-row "View Media" (gallery) and "Add Media"
 * (create a post for that student) actions. Teachers are scoped to their room students.
 */
import { useState } from "react";
import dynamic from "next/dynamic";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, Plus } from "lucide-react";

import { getInitials } from "@/lib/format";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ServerDataTable,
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

import { listStudentsMediaAction } from "../actions";
import type { StudentMediaItem } from "../types";

// Lazy-loaded: shipped in its own client chunk, fetched on demand instead of in the parent's bundle.
const CreatePostDialog = dynamic(() =>
  import("./create-post-dialog").then((m) => m.CreatePostDialog),
);
const StudentGallery = dynamic(() =>
  import("./student-gallery").then((m) => m.StudentGallery),
);

export function MediaStudentsTable() {
  const queryClient = useQueryClient();
  const [addFor, setAddFor] = useState<StudentMediaItem | null>(null);
  const [viewFor, setViewFor] = useState<StudentMediaItem | null>(null);

  const list = usePaginatedList<StudentMediaItem, Record<string, never>>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["media", "students"],
    pageSize: 20,
    initialFilters: {},
    fetcher: ({ page, pageSize, search, sortBy, sortDir }) =>
      listStudentsMediaAction({ page, pageSize, search, sortBy, sortDir }),
  });

  const columns: DataColumn<StudentMediaItem>[] = [
    {
      id: "name",
      header: "Student",
      sortable: true,
      cell: (s) => (
        <div className="flex items-center gap-2">
          <Avatar className="size-8">
            {s.image_url ? (
              <AvatarImage src={s.image_url} alt={s.name ?? ""} />
            ) : null}
            <AvatarFallback>{getInitials(s.name)}</AvatarFallback>
          </Avatar>
          <span className="font-medium">{s.name ?? "-"}</span>
        </div>
      ),
    },
    {
      id: "posts",
      header: "Total Media",
      headerClassName: "text-center",
      cellClassName: "text-center",
      cell: (s) => <Badge variant="secondary">{s.post_count}</Badge>,
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (s) => (
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setViewFor(s)}>
            <Eye className="size-4" /> View Media
          </Button>
          <Button size="sm" onClick={() => setAddFor(s)}>
            <Plus className="size-4" /> Add Media
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(s) => s.kid_id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No students found."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search student name…"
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

      {addFor ? (
        <CreatePostDialog
          key={addFor.kid_id}
          open
          onOpenChange={(open) => {
            if (!open) {
              setAddFor(null);
              void queryClient.invalidateQueries({ queryKey: ["media"] });
            }
          }}
          presetStudent={{ id: addFor.kid_id, name: addFor.name }}
        />
      ) : null}

      <Dialog
        open={viewFor !== null}
        onOpenChange={(open) => !open && setViewFor(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{`${viewFor?.name ?? "Student"}'s Media`}</DialogTitle>
            <DialogDescription>
              Posts shared for this student.
            </DialogDescription>
          </DialogHeader>
          {viewFor ? (
            <StudentGallery kidId={viewFor.kid_id} showHeader={false} />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
