import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { kidScopeFor } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { ParentDetailView } from "@/features/parents";
import { getParent } from "@/features/parents/services/parents.service";
import { getStudent } from "@/features/students/services/students.service";

export const metadata: Metadata = buildMetadata({
  title: "Parent",
  path: ROUTES.schoolAdmin.parents,
  noIndex: true,
});

export default async function ParentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const parentId = Number(id);
  if (!Number.isInteger(parentId)) notFound();

  const parent = await getParent(parentId);
  if (!parent) notFound();

  /* A written role opens a parent of a child within its reach on the Parents
     screen; the built-in roles are let in or turned away by the proxy. */
  const user = await getCurrentUser();
  if (user?.role === ROLE.CUSTOM) {
    const reach = await kidScopeFor(user, "parents");
    if (
      reach !== undefined &&
      (!parent.student_id || !reach.includes(parent.student_id))
    ) {
      notFound();
    }
  }

  /* The child's record holds the family, so the other parents come from there
     — there is no endpoint that answers "who else does this child have". */
  const child = parent.student_id ? await getStudent(parent.student_id) : null;
  const coParents = (child?.guardians ?? [])
    .filter((g) => g.id !== parent.id)
    .map((g) => ({
      id: g.id,
      name: g.name,
      relationship: g.relationship,
      phone_number: g.phone_number,
      is_primary: g.is_primary,
      parent_priority: g.parent_priority,
    }));

  return (
    <div className="space-y-4">
      <PageHeader
        title={parent.name ?? "Parent"}
        description={parent.relationship ?? "Guardian"}
        backHref={ROUTES.schoolAdmin.parents}
      />
      <ParentDetailView parent={parent} coParents={coParents} />
    </div>
  );
}
