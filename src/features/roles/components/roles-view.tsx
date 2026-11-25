"use client";

/**
 * Roles, and what each one reaches.
 *
 * Built-in Staff comes first: what a staff account does in the app today, to
 * look at and copy, never to change. The school's own roles follow. School admin and
 * Parent are not listed — they keep their account type's rules, never a
 * role's.
 *
 * A written role is given to a member of staff on the Staff page. Their menu
 * and pages follow it now; the checks inside each screen move over one by one,
 * and the page says so.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Eye, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/shared/ui";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorState } from "@/shared/ui/error-state";
import { PageHeader } from "@/shared/ui/page-header";

import { deleteRoleAction, listRolesAction } from "../actions";
import {
  ACCESS,
  ACCESS_LABEL,
  ACCESS_ORDER,
  ROLE_SCOPE_LABEL,
  type AccessLevel,
} from "../modules";
import type { RoleListItem } from "../types";
import { RoleSheet } from "./role-sheet";

/** "4 admin · 6 read" — what a role reaches, without listing every row. */
function summarise(
  role: RoleListItem,
): { level: AccessLevel; count: number }[] {
  const counts = new Map<AccessLevel, number>();
  for (const level of Object.values(role.access)) {
    if (level === ACCESS.NONE) continue;
    counts.set(level, (counts.get(level) ?? 0) + 1);
  }
  return ACCESS_ORDER.filter((level) => counts.has(level)).map((level) => ({
    level,
    count: counts.get(level)!,
  }));
}

const TONE: Record<AccessLevel, string> = {
  none: "bg-muted text-muted-foreground",
  read: "bg-info-soft text-info-foreground",
  write: "bg-success-soft text-success-foreground",
  admin: "bg-danger-soft text-danger-foreground",
};

type Sheet =
  | { mode: "new" }
  | { mode: "edit"; role: RoleListItem }
  | { mode: "copy"; role: RoleListItem };

export function RolesView() {
  /* Writing roles is Admin on Roles for a written role; Read looks only. */
  /* Only School Admin reaches this page; nothing on it is read-only for them. */
  const canWrite = true;
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["roles"],
    queryFn: () => listRolesAction(),
  });
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [removing, setRemoving] = useState<RoleListItem | null>(null);

  const roles = query.data && !("error" in query.data) ? query.data : [];
  const failed = query.isError || (query.data && "error" in query.data);

  const remove = async (role: RoleListItem) => {
    const result = await deleteRoleAction(role.id);
    setRemoving(null);
    if (!result.ok) return toast.error(result.error);
    toast.success("Role removed");
    void queryClient.invalidateQueries({ queryKey: ["roles"] });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Roles Management"
        description="What each kind of account may see and do."
        actions={
          canWrite ? (
            <Button onClick={() => setSheet({ mode: "new" })}>
              <Plus className="size-4" /> New role
            </Button>
          ) : undefined
        }
      />

      <p className="rounded-control border border-border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">
        Give a role to a member of staff on their Staff page. Their menu then
        shows only what the role opens; the screens inside are being moved over
        to the roles one by one. Built-in roles work as they always have.
      </p>

      {query.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 rounded-control" />
          ))}
        </div>
      ) : failed ? (
        <ErrorState
          title="We could not load the roles"
          onRetry={() => void query.refetch()}
        />
      ) : roles.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No roles yet"
          description="Write one and choose what it can reach."
        />
      ) : (
        <div className="rounded-card border border-border bg-card p-4 shadow-card">
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {roles.map((role) => (
              <li
                key={role.id}
                className="flex flex-col rounded-control border border-border px-4 py-3.5"
              >
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 text-[14px] font-bold">
                      {role.name}
                      {role.is_system ? (
                        <span className="rounded-chip bg-muted px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
                          Built in
                        </span>
                      ) : null}
                    </p>
                    {role.description ? (
                      <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                        {role.description}
                      </p>
                    ) : null}
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {ROLE_SCOPE_LABEL[role.scope]}
                      {role.is_system
                        ? ""
                        : ` · ${role.holders} ${role.holders === 1 ? "person" : "people"}`}
                    </p>
                  </div>
                  {role.is_system || !canWrite ? (
                    <Button
                      variant="soft-success"
                      size="icon"
                      className="size-8 shrink-0 rounded-chip"
                      title="View"
                      aria-label={`View ${role.name}`}
                      onClick={() => setSheet({ mode: "edit", role })}
                    >
                      <Eye className="size-4" />
                    </Button>
                  ) : (
                    <Button
                      variant="soft-success"
                      size="icon"
                      className="size-8 shrink-0 rounded-chip"
                      title="Edit"
                      aria-label={`Edit ${role.name}`}
                      onClick={() => setSheet({ mode: "edit", role })}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  )}
                  {canWrite ? (
                    <Button
                      variant="outline"
                      size="icon"
                      className="size-8 shrink-0 rounded-chip"
                      title="Make a copy"
                      aria-label={`Copy ${role.name}`}
                      onClick={() => setSheet({ mode: "copy", role })}
                    >
                      <Copy className="size-4" />
                    </Button>
                  ) : null}
                  {role.is_system || !canWrite ? null : (
                    <Button
                      variant="soft-danger"
                      size="icon"
                      className="size-8 shrink-0 rounded-chip"
                      title="Remove"
                      aria-label={`Remove ${role.name}`}
                      onClick={() => setRemoving(role)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>

                <div className="mt-auto flex flex-wrap gap-1.5 pt-2.5">
                  {summarise(role).map(({ level, count }) => (
                    <span
                      key={level}
                      className={cn(
                        "rounded-chip px-2 py-1 text-[12px] font-bold",
                        TONE[level],
                      )}
                    >
                      {count} {ACCESS_LABEL[level].toLowerCase()}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {sheet ? (
        <RoleSheet
          key={sheet.mode === "new" ? "new" : `${sheet.mode}-${sheet.role.id}`}
          role={sheet.mode === "edit" ? sheet.role : null}
          copyOf={sheet.mode === "copy" ? sheet.role : null}
          open
          onOpenChange={(open) => !open && setSheet(null)}
          onCopy={
            canWrite ? (role) => setSheet({ mode: "copy", role }) : undefined
          }
          viewOnly={!canWrite}
        />
      ) : null}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove ${removing?.name ?? "this role"}?`}
        description="It stays in the log. A role somebody holds cannot be removed."
        confirmLabel="Remove role"
        destructive
        onConfirm={() => {
          if (removing) void remove(removing);
        }}
      />
    </div>
  );
}
