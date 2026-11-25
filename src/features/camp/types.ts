/** A camp registration (subset used by the confirmation page). */
export interface CampRegistrationView {
  id: number;
  student_name: string | null;
  parent_name: string | null;
  email: string | null;
  amount: number | null;
  payment_status: string;
  sessions: { id: number; label: string }[];
  created_at: string | null;
}
