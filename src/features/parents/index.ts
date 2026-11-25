/**
 * Public surface of the Parents feature (read-only). The server-only service
 * (`./services/parents.service`) is imported directly by server components.
 */
export { ParentsTable } from "./components/parents-table";
export { ParentDetailView } from "./components/parent-detail-view";

export { listParentsAction } from "./actions";

export { parentListQuerySchema } from "./schemas";
export type { ParentListQuery } from "./schemas";
export type { ParentListItem, ParentDetail } from "./types";
