/**
 * Public surface of the Rooms feature. The server-only service
 * (`./services/rooms.service`) is imported directly by server components.
 */
export { RoomsTable } from "./components/rooms-table";
export { RoomForm } from "./components/room-form";
export { RoomDetailView } from "./components/room-detail-view";
export { RoomHistoryTable } from "./components/room-history-table";

export {
  roomMemberOptionsAction,
  setRoomMembersAction,
  listRoomsAction,
  listRoomHistoryAction,
  createRoomAction,
  updateRoomAction,
  deactivateRoomAction,
  activateRoomAction,
} from "./actions";

export {
  roomFormSchema,
  roomListQuerySchema,
  roomHistoryQuerySchema,
} from "./schemas";
export type { RoomFormInput, RoomListQuery, RoomHistoryQuery } from "./schemas";
export type {
  RoomListItem,
  RoomDetail,
  RoomMember,
  RoomHistoryRow,
} from "./types";
