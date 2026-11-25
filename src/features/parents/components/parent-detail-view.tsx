/**
 * One parent: who they are, whose parent they are, and who else that child has.
 *
 * The same record the app opens from its parents list, and drawn like the
 * student record beside it — the face centred with nothing around it, then the
 * details as label-and-answer lines, then the child, then the other parents.
 * It used to be two boxed cards with a three-column grid inside them, which put
 * a card in a panel in a page and read as a form rather than as a person.
 */
import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, Users } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { formatPhone, getInitials } from "@/lib/format";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";

import type { ParentDetail } from "../types";

/** A parent of the same child — everything this view needs of them. */
export interface CoParent {
  id: number;
  name: string | null;
  relationship: string | null;
  phone_number: string | null;
  is_primary: boolean;
  parent_priority: number | null;
}

export function ParentDetailView({
  parent,
  coParents = [],
}: {
  parent: ParentDetail;
  coParents?: CoParent[];
}) {
  const isEmergency = (parent.parent_priority ?? 0) > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center gap-2 pt-1 pb-2 text-center">
        <Avatar className="size-20">
          {parent.image_url ? (
            <AvatarImage src={parent.image_url} alt={parent.name ?? ""} />
          ) : null}
          <AvatarFallback className="text-xl">
            {getInitials(parent.name)}
          </AvatarFallback>
        </Avatar>
        <div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <p className="text-base font-semibold">{parent.name ?? "Parent"}</p>
            {parent.is_primary ? (
              <Badge className="bg-success-soft text-success-foreground">
                PRIMARY
              </Badge>
            ) : null}
            {isEmergency ? (
              <Badge className="bg-warning-soft text-warning-foreground">
                EMERGENCY
              </Badge>
            ) : null}
          </div>
          <span className="mt-1.5 inline-block rounded-chip bg-muted px-3 py-1 text-[12px] font-bold text-muted-foreground">
            {parent.relationship?.trim() || "Parent"}
          </span>
        </div>
      </div>

      <FieldList
        fields={[
          {
            label: "Contact number",
            value: formatPhone(parent.phone_number),
          },
          { label: "Email", value: parent.email },
          { label: "Address", value: parent.address },
        ]}
      />

      {/* Their child — the row of the table this record came from. */}
      <div>
        <p className="mb-2 text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
          Children ({parent.student_id ? 1 : 0})
        </p>
        {parent.student_id ? (
          <Link
            href={ROUTES.schoolAdmin.studentDetail(parent.student_id)}
            className="flex items-center gap-3 rounded-chip border border-border bg-card px-4 py-3 transition-colors hover:bg-muted/40"
          >
            <Avatar className="size-9">
              <AvatarFallback>
                {getInitials(parent.student_name)}
              </AvatarFallback>
            </Avatar>
            <span className="flex-1 truncate text-[14px] font-bold">
              {parent.student_name ?? "Child"}
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        ) : (
          <p className="text-sm text-muted-foreground">
            No child is linked to this parent.
          </p>
        )}
      </div>

      {/* And who else that child has — the reason a school looks a parent up at
          all is usually to find the other one. */}
      <div>
        <p className="mb-2 text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
          {parent.student_name
            ? `Other parents of ${parent.student_name}`
            : "Other parents"}{" "}
          ({coParents.length})
        </p>
        {coParents.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-chip border border-border bg-card px-4 py-6 text-center">
            <Users className="size-4 text-muted-foreground" />
            <p className="text-xs text-muted-foreground">
              This child has no other parent on file.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {coParents.map((row) => (
              <div
                key={row.id}
                className="flex items-center gap-3 rounded-chip border border-border bg-card px-4 py-3"
              >
                <Avatar className="size-9">
                  <AvatarFallback>{getInitials(row.name)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-[14px] font-bold">
                      {row.name ?? "Parent"}
                    </p>
                    {row.is_primary ? (
                      <Badge className="bg-success-soft text-success-foreground">
                        PRIMARY
                      </Badge>
                    ) : null}
                    {(row.parent_priority ?? 0) > 0 ? (
                      <Badge className="bg-warning-soft text-warning-foreground">
                        EMERGENCY
                      </Badge>
                    ) : null}
                  </div>
                  <p className="truncate text-[12px] text-muted-foreground">
                    {[row.relationship, formatPhone(row.phone_number)]
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Label on the left, what it says on the right — the record's own shape. */
function FieldList({
  fields,
}: {
  fields: { label: string; value: ReactNode }[];
}) {
  return (
    <dl className="rounded-chip border border-border bg-card px-4">
      {fields.map((field) => (
        <div
          key={field.label}
          className="flex items-start justify-between gap-4 border-t border-border py-2.5 first:border-t-0"
        >
          <dt className="text-xs text-muted-foreground">{field.label}</dt>
          <dd className="text-right text-[14px] font-semibold">
            {field.value || <span className="text-border">—</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
