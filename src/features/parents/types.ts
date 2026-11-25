/**
 * Parents feature DTOs. A "parent" is a `kid_second_parents` row (a guardian linked to a
 * kid), exactly as the legacy `ParentController` lists them (CLAUDE.md §4). Read-only on
 * the web — parents are created/edited through the Student wizard.
 */
export interface ParentListItem {
  id: number;
  /** Parent name, falling back to the kid's `guardian_name` (legacy COALESCE). */
  name: string | null;
  student_id: number | null;
  student_name: string | null;
  phone_number: string | null;
  /** Linked user's profile image (relative storage path). */
  image: string | null;
}

export interface ParentDetail {
  id: number;
  name: string | null;
  email: string | null;
  phone_number: string | null;
  relationship: string | null;
  address: string | null;
  is_primary: boolean;
  parent_priority: number | null;
  student_id: number | null;
  student_name: string | null;
  image: string | null;
  image_url: string | null;
}
