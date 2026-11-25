/**
 * Public surface of the Group Conversations feature (Phase 7b). The server-only service is
 * imported directly by route handlers, never here.
 */
export { ConversationsView } from "./components/conversations-view";

export {
  listContactsAction,
  listGroupStudentsAction,
  openGroupAction,
  setConversationTypeAction,
} from "./actions";

export type {
  ChatType,
  ConversationContactRow,
  GroupDetail,
  StudentListItem,
} from "./types";
