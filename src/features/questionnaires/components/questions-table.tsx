"use client";

/**
 * Questions list — mirrors the legacy `QuestionnaireController::index` DataTable (CLAUDE.md §6)
 * on the shared ServerDataTable. Columns: Sr No. · Question · Input Type · Options · Action.
 * Options show the first two answers + "…" for Multiple Choice, or "N/A" for Input. Actions:
 * View (dialog), Edit, Delete. School portal users can add, edit, and delete.
 */
import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { useCan } from "@/providers/auth-provider";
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
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { deleteQuestionAction, listQuestionsPageAction } from "../actions";
import { QUESTION_INPUT_TYPE, type QuestionItem } from "../types";

// Lazy-loaded edit form: opened in a dialog from the row action instead of a page.
const QuestionForm = dynamic(() =>
  import("./question-form").then((m) => m.QuestionForm),
);

export function QuestionsTable() {
  /* Writing questions is the office's — Admin on Questionnaire for a written
     role. The built-in roles keep the page as it was. */
  const canWrite = useCan("questionnaire", "admin") ?? true;
  const queryClient = useQueryClient();
  const [toDelete, setToDelete] = useState<QuestionItem | null>(null);
  const [toView, setToView] = useState<QuestionItem | null>(null);
  const [toEdit, setToEdit] = useState<QuestionItem | null>(null);

  const list = usePaginatedList<QuestionItem, Record<string, never>>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["questions"],
    pageSize: 20,
    initialFilters: {},
    fetcher: ({ page, pageSize, search, sortBy, sortDir }) =>
      listQuestionsPageAction({ page, pageSize, search, sortBy, sortDir }),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["questions"] });

  const [onConfirmDelete, isDeleting] = useOnce(async () => {
    if (!toDelete) return;
    const res = await deleteQuestionAction(toDelete.id);
    if (res.ok) {
      toast.success("Question deleted.");
      await invalidate();
    } else {
      toast.error(res.error);
    }
    setToDelete(null);
  });

  const columns: DataColumn<QuestionItem>[] = [
    {
      id: "question",
      header: "Question",
      sortable: true,
      cell: (q) => (
        <span className="block max-w-xs whitespace-normal">
          {q.question ?? "-"}
        </span>
      ),
    },
    {
      id: "input_type",
      header: "Input Type",
      sortable: true,
      cell: (q) => q.input_type ?? "-",
    },
    {
      id: "options",
      header: "Options",
      cell: (q) => {
        if (q.input_type !== QUESTION_INPUT_TYPE.MULTIPLE_CHOICE) {
          return <span className="text-muted-foreground">N/A</span>;
        }
        const answers = q.options
          .map((o) => o.answer)
          .filter((a): a is string => !!a);
        const shown = answers.slice(0, 2).join(", ");
        const more = answers.length > 2;
        return (
          <button
            type="button"
            className="block max-w-xs text-left whitespace-normal hover:underline"
            onClick={() => setToView(q)}
            title="View options"
          >
            {shown}
            {more ? " …" : ""}
          </button>
        );
      },
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (q) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="soft-info"
            size="icon"
            className="size-8 rounded-chip"
            title="View"
            onClick={() => setToView(q)}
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
                onClick={() => setToEdit(q)}
              >
                <Pencil className="size-4" />
              </Button>
              <Button
                variant="soft-danger"
                size="icon"
                className="size-8 rounded-chip"
                title="Delete"
                onClick={() => setToDelete(q)}
              >
                <Trash2 className="size-4" />
              </Button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(q) => q.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No questions found."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search questions…"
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
            <Button
              render={<Link href={ROUTES.schoolAdmin.questionnaireNew} />}
            >
              <Plus className="size-4" /> Add Question
            </Button>
          ) : undefined
        }
      />

      {/* View question (legacy view modal) */}
      <Dialog
        open={toView !== null}
        onOpenChange={(open) => !open && setToView(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Question</DialogTitle>
            <DialogDescription>
              {toView?.input_type === QUESTION_INPUT_TYPE.MULTIPLE_CHOICE
                ? "Multiple choice"
                : "Free text"}
            </DialogDescription>
          </DialogHeader>

          {/* The question itself, then the answers it offers — the app's card,
              where the options are the question really: a choice list nobody
              can see is a question nobody can check. */}
          <p className="text-[15px] font-bold">
            {toView?.question ?? "Untitled question"}
          </p>

          {toView?.input_type === QUESTION_INPUT_TYPE.MULTIPLE_CHOICE ? (
            <div className="space-y-2">
              <p className="text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
                Options · {toView.options.length}
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {toView.options.map((o) => (
                  <li
                    key={o.id}
                    className="rounded-chip border border-border px-2.5 py-1 text-xs font-semibold"
                  >
                    {o.answer ?? "—"}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Families type their own answer to this one.
            </p>
          )}

          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Close
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit question (legacy edit page → dialog) */}
      <Dialog
        open={toEdit !== null}
        onOpenChange={(open) => !open && setToEdit(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Question</DialogTitle>
            <DialogDescription>
              Update the question and its options.
            </DialogDescription>
          </DialogHeader>
          {toEdit ? (
            <QuestionForm
              mode="edit"
              initial={toEdit}
              embedded
              onCancel={() => setToEdit(null)}
              onSuccess={async () => {
                setToEdit(null);
                await invalidate();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>Delete question?</ConfirmDialogTitle>
            <ConfirmDialogDescription>
              The question comes off the questionnaire along with its answers.
              Replies families have already given are kept.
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
