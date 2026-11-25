/**
 * Rooms (classrooms) feature DTOs — JSON-safe. Mirrors the legacy `rooms` +
 * `room_kids`/`room_teachers` (CLAUDE.md §4, §6). "Active" rooms have `deleted_at = null`;
 * "Inactive" rooms are soft-deleted (legacy Deactivate/Activate).
 */
export interface RoomListItem {
  id: number;
  name: string | null;
  room_type: number;
  room_type_label: string;
  age_range: string | null;
  assigned_students: number;
  capacity: string | null;
  is_active: boolean;
}

export interface RoomMember {
  id: number;
  name: string | null;
  is_head?: boolean;
}

export interface RoomDetail {
  id: number;
  name: string | null;
  room_type: number;
  room_type_label: string;
  capacity: string | null;
  start_year: number | null;
  start_month: number | null;
  end_year: number | null;
  end_month: number | null;
  age_range: string | null;
  is_active: boolean;
  students: RoomMember[];
  teachers: RoomMember[];
}

/** A row on the global room assignment-history page (legacy `rooms/history`). */
export interface RoomHistoryRow {
  id: number;
  room_name: string | null;
  student_name: string | null;
  assigned_on: string | null;
  assigned_by: string | null;
  removed_on: string | null;
  removed_by: string | null;
}
