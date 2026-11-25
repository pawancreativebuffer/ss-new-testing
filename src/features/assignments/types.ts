/** A member of staff assigned to a student by name. */
export interface AssignedStaff {
  /** The staff member's login — what an assignment is held by. */
  user_id: number;
  /** `teachers.id`, for opening their record. */
  teacher_id: number;
  name: string | null;
  designation: string | null;
  image_url: string | null;
}

/** A student assigned to a member of staff by name. */
export interface AssignedStudent {
  id: number;
  name: string | null;
  image_url: string | null;
  /** 1 active, 0 inactive. */
  status: number;
}
