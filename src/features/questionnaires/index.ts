/**
 * Public surface of the Questionnaires feature. The server-only service
 * (`./services/questionnaires.service`) is imported directly by route handlers/pages.
 */
export { QuestionsTable } from "./components/questions-table";
export { QuestionForm } from "./components/question-form";

export {
  listQuestionsAction,
  createQuestionAction,
  updateQuestionAction,
  deleteQuestionAction,
  listResponseUsersAction,
  getUserAnswersAction,
} from "./actions";

export {
  questionStoreSchema,
  questionUpdateSchema,
  responseListQuerySchema,
} from "./schemas";
export type { QuestionStoreInput, QuestionUpdateInput } from "./schemas";
export type {
  QuestionItem,
  QuestionOptionItem,
  ResponseUserItem,
  UserAnswerItem,
} from "./types";
