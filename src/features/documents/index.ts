/**
 * Public surface of the Documents feature. The server-only service
 * (`./services/documents.service`) is imported directly by route handlers/pages, never here.
 */
export { DocumentsView } from "./components/documents-view";
export { DocumentsTable } from "./components/documents-table";

export {
  listDocumentsAction,
  getDocumentDetailAction,
  documentRecipientOptionsAction,
  createDocumentAction,
  deleteDocumentAction,
} from "./actions";

export {
  documentCreateSchema,
  documentListQuerySchema,
  signDocumentSchema,
} from "./schemas";
export type {
  DocumentCreateInput,
  DocumentListQuery,
  SignDocumentInput,
} from "./schemas";
export type {
  DocumentListItem,
  DocumentDetail,
  DocumentSignItem,
} from "./types";
