import { Badge } from "@/components/ui/badge";

/** Active / Inactive pill for a student's `status`. */
export function StudentStatusBadge({ status }: { status: number }) {
  return status === 1 ? (
    <Badge className="bg-chart-2/15 text-chart-2">Active</Badge>
  ) : (
    <Badge variant="secondary">Inactive</Badge>
  );
}

/** Onboarding completeness pill for a student's `form_status`. */
export function FormStatusBadge({ value }: { value: string }) {
  return value === "1" ? (
    <Badge className="bg-chart-2/15 text-chart-2">Complete</Badge>
  ) : (
    <Badge variant="outline">Incomplete</Badge>
  );
}
