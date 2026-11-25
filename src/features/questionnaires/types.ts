/**
 * Questionnaires feature DTOs — JSON-safe. Mirror the legacy `questions` + `question_options`
 * + `questionnaires` (CLAUDE.md §6). A `question` has an `input_type` of "Input" (free text) or
 * "Multiple Choice" (with `question_options`). User responses live in `questionnaires`, whose
 * `options_ids` is a comma-separated list of selected option ids — or, for an Input question, a
 * single option id whose `answer` holds the typed text.
 */

export const QUESTION_INPUT_TYPE = {
  INPUT: "Input",
  MULTIPLE_CHOICE: "Multiple Choice",
} as const;

export interface QuestionOptionItem {
  id: number;
  answer: string | null;
}

export interface QuestionItem {
  id: number;
  question: string | null;
  input_type: string | null;
  status: number;
  options: QuestionOptionItem[];
}

/** A user who has submitted at least one questionnaire response. */
export interface ResponseUserItem {
  id: number;
  name: string | null;
  image_url: string | null;
}

/** One question + this user's answer (legacy `userAnswers`). */
export interface UserAnswerItem {
  question_id: number;
  question: string | null;
  input_type: string | null;
  /** Resolved answers for a Multiple Choice question. */
  selected_options: string[];
  /** Resolved free-text answer for an Input question. */
  text_answer: string | null;
}
