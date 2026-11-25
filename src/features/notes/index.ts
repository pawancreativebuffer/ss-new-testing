/**
 * Public surface of the Notes feature. The server-only service
 * (`./services/notes.service`) is imported directly by route handlers/pages, never here.
 */
export { NotesTable } from "./components/notes-table";
export { NoteForm } from "./components/note-form";
export { NoteDetailView } from "./components/note-detail-view";

export {
  listNotesAction,
  exportNotesAction,
  getNoteAction,
  studentOptionsAction,
  createNoteAction,
  updateNoteAction,
  changeNoteStatusAction,
  deleteNoteAction,
  toggleNoteLikeAction,
} from "./actions";

export {
  noteCreateSchema,
  noteUpdateSchema,
  noteChangeStatusSchema,
  noteListQuerySchema,
} from "./schemas";
export type {
  NoteCreateInput,
  NoteUpdateInput,
  NoteChangeStatusInput,
  NoteListQuery,
} from "./schemas";
export type { NoteListItem, NoteDetail, StudentOption } from "./types";
