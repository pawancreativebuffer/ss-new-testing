"use client";

/**
 * Create/edit a question (legacy `createQuestion` / `updateQuestion`). Input type "Input" is a
 * free-text question; "Multiple Choice" reveals a dynamic list of options (at least one).
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCloseAfterSave } from "@/shared/ui/route-drawer";

import { createQuestionAction, updateQuestionAction } from "../actions";
import { QUESTION_INPUT_TYPE, type QuestionItem } from "../types";

const TYPE_OPTIONS = [
  { value: QUESTION_INPUT_TYPE.INPUT, label: "Input (free text)" },
  { value: QUESTION_INPUT_TYPE.MULTIPLE_CHOICE, label: "Multiple Choice" },
];

export function QuestionForm({
  mode,
  initial = null,
  embedded = false,
  onSuccess,
  onCancel,
}: {
  mode: "create" | "edit";
  initial?: QuestionItem | null;
  /** When rendered inside a dialog: suppress page navigation and use the callbacks below. */
  embedded?: boolean;
  onSuccess?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const closeAfterSave = useCloseAfterSave();
  const queryClient = useQueryClient();
  const [isPending, start] = useTransition();
  const isEdit = mode === "edit";

  const [question, setQuestion] = useState(initial?.question ?? "");
  /*
   * A new question starts where the app starts it.
   *
   * The phone app opens on Multiple Choice, which is what nearly every
   * drop-off question is, and this opened on Input — so the same blank form
   * asked for different things depending on which screen you reached it from.
   */
  const [inputType, setInputType] = useState(
    initial?.input_type ?? QUESTION_INPUT_TYPE.MULTIPLE_CHOICE,
  );
  /*
   * One empty option, not two.
   *
   * Two blank boxes read as a question that already has two answers and is
   * waiting to be filled in, and the second one is left empty more often than
   * it is used. A question needs one answer to start with; "Add option" is
   * right underneath for the next.
   */
  const [options, setOptions] = useState<string[]>(
    initial?.options.length ? initial.options.map((o) => o.answer ?? "") : [""],
  );
  // Per-field errors keyed by field name (question · options).
  const [errors, setErrors] = useState<Record<string, string>>({});

  const isMultiple = inputType === QUESTION_INPUT_TYPE.MULTIPLE_CHOICE;

  const setOption = (i: number, value: string) =>
    setOptions((prev) => prev.map((o, idx) => (idx === i ? value : o)));
  const addOption = () => setOptions((prev) => [...prev, ""]);
  const removeOption = (i: number) =>
    setOptions((prev) => prev.filter((_, idx) => idx !== i));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();

    // Client-side validation → inline messages under the offending field.
    const nextErrors: Record<string, string> = {};
    if (!question.trim()) nextErrors.question = "Question is required";
    if (isMultiple && options.every((o) => !o.trim())) {
      nextErrors.options = "Add at least one option.";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const payload = {
      ...(isEdit ? { id: initial?.id } : {}),
      question,
      input_type: inputType,
      options: isMultiple ? options : [],
    };
    start(async () => {
      const res = isEdit
        ? await updateQuestionAction(payload)
        : await createQuestionAction(payload);
      if (res.ok) {
        toast.success(isEdit ? "Question updated." : "Question created.");
        /* Fire and forget: awaiting every query in the cache holds the
           panel open until the slowest of them answers. */
        void queryClient.invalidateQueries();
        if (embedded) {
          onSuccess?.();
        } else {
          closeAfterSave(ROUTES.schoolAdmin.questionnaire);
        }
      } else {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
      }
    });
  };

  return (
    <form
      onSubmit={submit}
      /* Nothing in the form is squeezed; the panel scrolls. */
      className="flex flex-1 flex-col gap-5 [&>*]:shrink-0"
    >
      <div className="space-y-1.5">
        <Label htmlFor="question">
          Question <span className="text-destructive">*</span>
        </Label>
        <Textarea
          id="question"
          rows={3}
          value={question}
          onChange={(e) => {
            setQuestion(e.target.value);
            setErrors((p) => ({ ...p, question: "" }));
          }}
          maxLength={255}
          placeholder="Did your child sleep well?"
          aria-invalid={!!errors.question}
        />
        {errors.question ? (
          <p className="text-xs text-destructive">{errors.question}</p>
        ) : null}
      </div>

      {/* Two answer types, shown rather than hidden in a menu. */}
      <div className="space-y-1.5">
        <Label>Answer type</Label>
        <div className="flex gap-2">
          {TYPE_OPTIONS.map((option) => {
            const on = inputType === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setInputType(option.value)}
                aria-pressed={on}
                className={cn(
                  "h-10 flex-1 rounded-control border text-[14px] font-bold transition-colors",
                  on
                    ? "border-danger-soft bg-danger-soft text-danger-foreground"
                    : "border-border text-muted-foreground hover:bg-muted",
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {isMultiple ? (
        <div className="space-y-2">
          <Label>
            Options <span className="text-destructive">*</span>
          </Label>
          {options.map((opt, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                value={opt}
                onChange={(e) => setOption(i, e.target.value)}
                placeholder={`Option ${i + 1}`}
              />
              {options.length > 1 ? (
                <Button
                  type="button"
                  variant="soft-danger"
                  size="icon"
                  className="size-9 shrink-0 rounded-chip"
                  aria-label={`Remove option ${i + 1}`}
                  onClick={() => removeOption(i)}
                >
                  <X className="size-4" />
                </Button>
              ) : null}
            </div>
          ))}
          <Button
            type="button"
            variant="soft-success"
            className="w-full"
            onClick={addOption}
          >
            <Plus className="size-4" /> Add option
          </Button>
          {errors.options ? (
            <p className="text-xs text-destructive">{errors.options}</p>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Families type their own answer to this one.
        </p>
      )}

      <div className="mt-auto flex items-center justify-end gap-2 border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => (embedded ? onCancel?.() : router.back())}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          {isEdit ? "Save changes" : "Add question"}
        </Button>
      </div>
    </form>
  );
}
