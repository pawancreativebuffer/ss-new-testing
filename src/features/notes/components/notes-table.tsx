"use client";

/**
 * Notes list — mirrors the legacy `NoteController` index table (CLAUDE.md §6) on the shared
 * ServerDataTable. Columns: Sr No. · Student / Guardian · Note Details · Date & Time · Status ·
 * Document · Action. Actions: Edit (pending notes only), View, Download. The school-admin
 * approve/reject workflow lives in the Daily Activity queue (legacy parity).
 */
import { useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Eye, FileText, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { formatDate, getInitials } from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { useCan } from "@/providers/auth-provider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ErrorState,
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
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";
import { fileDownloadUrlAction } from "@/features/uploads/actions";

import {
  getNoteAction,
  listNotesAction,
  studentOptionsAction,
} from "../actions";
import type { NoteListItem } from "../types";

// Lazy-loaded detail/edit surfaces: opened in a dialog from the row actions instead of a page.
const NoteDetailView = dynamic(() =>
  import("./note-detail-view").then((m) => m.NoteDetailView),
);
const NoteForm = dynamic(() => import("./note-form").then((m) => m.NoteForm));

function StatusBadge({ status }: { status: number | null }) {
  if (status === 1) return <Badge variant="success">Approved</Badge>;
  if (status === 2) return <Badge variant="danger">Rejected</Badge>;
  return <Badge variant="warning">Pending</Badge>;
}

/**
 * View dialog body — fetches the full note once mounted (i.e. when opened).
 *
 * A failed read used to be indistinguishable from a slow one. There was no
 * error branch at all, so the panel sat on "Loading…" through three retries
 * and then said "Note not found" — which is what a note that does not exist
 * says, and tells whoever is waiting nothing about what went wrong or that
 * trying again might work. A read that fails now says so and offers the retry.
 */
function NoteViewBody({
  noteId,
  onDecided,
}: {
  noteId: number;
  onDecided: () => void;
}) {
  const {
    data: note,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["note-detail", noteId],
    queryFn: () => getNoteAction(noteId),
  });

  if (isError) {
    return (
      <ErrorState
        title="This note could not be opened"
        description={
          error instanceof Error ? error.message : "Please try again."
        }
        onRetry={() => void refetch()}
      />
    );
  }
  if (isPending) {
    return (
      <div className="py-8 text-center text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (!note) {
    return (
      <div className="py-8 text-center text-sm text-muted-foreground">
        Note not found.
      </div>
    );
  }
  return <NoteDetailView note={note} onDecided={onDecided} />;
}

/** Edit dialog body — fetches the note, then renders the embedded form. */
function NoteEditBody({
  noteId,
  onCancel,
  onSuccess,
}: {
  noteId: number;
  onCancel: () => void;
  onSuccess: () => void;
}) {
  const {
    data: note,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["note-detail", noteId],
    queryFn: () => getNoteAction(noteId),
  });
  /* Same reasoning as the view panel above: a read that failed must say so
     rather than wear the face of a note that does not exist. */
  if (isError) {
    return (
      <ErrorState
        title="This note could not be opened"
        description={
          error instanceof Error ? error.message : "Please try again."
        }
        onRetry={() => void refetch()}
      />
    );
  }
  if (isPending || !note) {
    return (
      <div className="py-8 text-center text-sm text-muted-foreground">
        {isPending
          ? "Loading…"
          : "We could not find that note. It may have been removed."}
      </div>
    );
  }
  return (
    <NoteForm
      mode="edit"
      noteId={noteId}
      initial={note}
      embedded
      onCancel={onCancel}
      onSuccess={onSuccess}
    />
  );
}

/**
 * Download the attached PDF, or the note details as a text file (legacy
 * download-note).
 *
 * The attachment is fetched by way of a link S3 itself labels as a download.
 * `download` on an ordinary link is ignored across origins, so the note's PDF
 * opened in a new tab and left the reader to save it by hand.
 */
async function downloadNote(n: NoteListItem) {
  if (n.file_url) {
    const ext = n.file_url.split(/[?#]/)[0]?.split(".").pop() ?? "pdf";
    const name = `${(n.student_name ?? "Student").replace(/\s+/g, "_")}_Note.${ext}`;
    const result = await fileDownloadUrlAction(n.file_url, name, "notes");
    const link = document.createElement("a");
    link.href = result.ok ? result.url : n.file_url;
    link.download = name;
    link.rel = "noopener";
    link.click();
    return;
  }
  const text = [
    `STUDENT: ${n.student_name ?? "Student"}`,
    `CREATED BY: ${n.created_by_name ?? "-"}`,
    `DATE: ${n.note_date ?? "-"} ${formatTimeLabel(n.note_time) ?? ""}`.trim(),
    "",
    "NOTE DETAILS:",
    n.description ?? "",
  ].join("\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${(n.student_name ?? "Student").replace(/\s+/g, "_")}_Note.txt`;
  link.click();
  URL.revokeObjectURL(url);
}

/** Where a note stands, and who wrote it — the app's own choices. */
const NOTE_STATUS_FILTER = [
  { value: "", label: "Any" },
  { value: "0", label: "Pending" },
  { value: "1", label: "Approved" },
  { value: "2", label: "Rejected" },
];
const WRITTEN_BY_FILTER = [
  { value: "", label: "Anyone" },
  { value: "me", label: "Me" },
  { value: "office", label: "Office" },
];

export function NotesTable() {
  /* Writing and changing notes is Write on Notes for a written role. */
  const canWrite = useCan("notes", "write") ?? true;
  const queryClient = useQueryClient();
  const [, startDownload] = useTransition();
  const [viewing, setViewing] = useState<NoteListItem | null>(null);
  const [editing, setEditing] = useState<NoteListItem | null>(null);
  const [creating, setCreating] = useState(false);

  /* Who it is about, where it stands, and who wrote it — the app's three. */
  const students = useQuery({
    queryKey: ["notes", "student-options"],
    queryFn: () => studentOptionsAction(),
  });

  const list = usePaginatedList<
    NoteListItem,
    { student: string; status: string; written_by: string }
  >({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["notes"],
    pageSize: 20,
    /* The order the app opens this list in. */
    initialSort: { sortBy: "id", sortDir: "desc" },
    initialFilters: { student: "", status: "", written_by: "" },
    fetcher: ({ page, pageSize, search, sortBy, sortDir, ...filters }) =>
      listNotesAction({
        page,
        pageSize,
        search,
        sortBy,
        sortDir,
        student_id: filters.student ? Number(filters.student) : undefined,
        status: filters.status ? Number(filters.status) : undefined,
        written_by:
          filters.written_by === "me" || filters.written_by === "office"
            ? filters.written_by
            : undefined,
      }),
  });

  const onDownload = (n: NoteListItem) => {
    startDownload(async () => {
      await downloadNote(n);
      toast.success("Note downloaded.");
    });
  };

  const columns: DataColumn<NoteListItem>[] = [
    {
      id: "student",
      header: "Student / Guardian",
      cell: (n) => (
        <div className="flex items-center gap-2">
          <Avatar className="size-9">
            {n.student_image_url ? (
              <AvatarImage
                src={n.student_image_url}
                alt={n.student_name ?? ""}
              />
            ) : null}
            <AvatarFallback>{getInitials(n.student_name)}</AvatarFallback>
          </Avatar>
          <div className="leading-tight">
            <div className="font-medium">{n.student_name ?? "Student"}</div>
            <div className="text-xs text-muted-foreground">
              By: {n.created_by_name ?? "-"}
            </div>
          </div>
        </div>
      ),
    },
    {
      id: "note",
      header: "Note Details",
      sortable: true,
      sortKey: "description",
      cell: (n) => (
        <span className="line-clamp-2 max-w-[260px] text-sm">
          {n.description ?? "-"}
        </span>
      ),
    },
    {
      id: "datetime",
      header: "Date & Time",
      sortable: true,
      sortKey: "note_date",
      cell: (n) => (
        <div className="leading-tight">
          <div className="font-medium whitespace-nowrap">
            {n.note_date ? formatDate(n.note_date) : "-"}
          </div>
          {n.note_time ? (
            <div className="text-xs text-muted-foreground">
              {formatTimeLabel(n.note_time)}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      cell: (n) => <StatusBadge status={n.status} />,
    },
    {
      id: "document",
      header: "Document",
      cell: (n) =>
        n.file_url ? (
          <Button
            variant="outline"
            size="sm"
            render={
              <a href={n.file_url} target="_blank" rel="noopener noreferrer" />
            }
          >
            <FileText className="size-4" /> PDF
          </Button>
        ) : (
          <span className="text-sm text-muted-foreground">None</span>
        ),
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (n) => (
        <div className="flex items-center justify-end gap-1">
          {canWrite && n.status === null ? (
            <Button
              variant="soft-success"
              size="icon"
              className="size-8 rounded-chip"
              title="Edit"
              onClick={() => setEditing(n)}
            >
              <Pencil className="size-4" />
            </Button>
          ) : null}
          <Button
            variant="soft-info"
            size="icon"
            className="size-8 rounded-chip"
            title="View"
            onClick={() => setViewing(n)}
          >
            <Eye className="size-4" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="size-8"
            title="Download"
            onClick={() => onDownload(n)}
          >
            <Download className="size-4" />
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
        rowKey={(n) => n.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No notes found."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search notes…"
        filters={
          <FilterMenu
            values={list.filters}
            defaults={{ student: "", status: "", written_by: "" }}
            onApply={list.applyFilters}
          >
            {(draft, set) => (
              <>
                <FilterField label="Student">
                  <FormSelect
                    value={draft.student}
                    onChange={(v) => set("student", v)}
                    options={[
                      { value: "", label: "Every student" },
                      ...(students.data ?? []),
                    ]}
                    placeholder="Every student"
                    className="w-full"
                  />
                </FilterField>
                <FilterField label="Status">
                  <FormSelect
                    value={draft.status}
                    onChange={(v) => set("status", v)}
                    options={NOTE_STATUS_FILTER}
                    placeholder="Any"
                    className="w-full"
                  />
                </FilterField>
                <FilterField label="Written by">
                  <FormSelect
                    value={draft.written_by}
                    onChange={(v) => set("written_by", v)}
                    options={WRITTEN_BY_FILTER}
                    placeholder="Anyone"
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
        sort={list.sort}
        onToggleSort={list.toggleSort}
        headerActions={
          canWrite ? (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> Add Note
            </Button>
          ) : undefined
        }
      />

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Note</DialogTitle>
            <DialogDescription>
              Share a note with a student&apos;s guardians.
            </DialogDescription>
          </DialogHeader>
          {creating ? (
            <NoteForm
              mode="create"
              embedded
              onCancel={() => setCreating(false)}
              onSuccess={() => setCreating(false)}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={viewing !== null}
        onOpenChange={(open) => !open && setViewing(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{viewing?.student_name ?? "Note"}</DialogTitle>
            <DialogDescription>Note details.</DialogDescription>
          </DialogHeader>
          {viewing ? (
            <NoteViewBody
              noteId={viewing.id}
              onDecided={() => {
                /*
                 * The panel stays; what it says changes.
                 *
                 * Approving is an answer given about the note being read, not a
                 * reason to leave it — the office approves one and reads the
                 * next line of it. So the note is asked for again, and the list
                 * behind with it, and the badge turns over where it is.
                 */
                void queryClient.invalidateQueries();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Note</DialogTitle>
            <DialogDescription>Update this note.</DialogDescription>
          </DialogHeader>
          {editing ? (
            <NoteEditBody
              noteId={editing.id}
              onCancel={() => setEditing(null)}
              onSuccess={() => setEditing(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
