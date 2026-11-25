import { Badge } from "@/components/ui/badge";

/** Active / Inactive pill for a teacher's `status`. */
export function TeacherStatusBadge({ status }: { status: number }) {
  return status === 1 ? (
    <Badge className="bg-chart-2/15 text-chart-2">Active</Badge>
  ) : (
    <Badge variant="secondary">Inactive</Badge>
  );
}
