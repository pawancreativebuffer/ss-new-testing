/**
 * Public surface of the Messaging feature (Phase 7a — Direct Messages). The server-only service
 * (`./services/messaging.service`) is imported directly by route handlers, never here.
 */
export { ChatFlowView } from "./components/chat-flow-view";
export { MessagesView } from "./components/messages-view";
export { ChatThread } from "./components/chat-thread";
export { openDirectChatAction } from "./chat-actions";
export type { ChatKind } from "./services/chat.service";

export {
  listContactsAction,
  listChatContactsAction,
  getChatThreadAction,
  sendMessageAction,
  markSeenAction,
} from "./actions";

export type { ContactItem, MessageItem, Thread, ThreadHeader } from "./types";
