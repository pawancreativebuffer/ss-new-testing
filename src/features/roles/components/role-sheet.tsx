"use client";

/**
 * Writing a role.
 *
 * A name, a line saying what it is for, which children it is about, and then
 * one decision per screen: no access, read, write, or admin. Four levels rather
 * than a list of checkboxes, because that is how a school actually talks about
 * it — "she can see attendance but not change it".
 *
 * The screens sit under the menu's own headings, and each heading sets all of
 * its screens at once: most roles are "this whole section read, a few things
 * write", and setting thirty rows by hand to get there is how mistakes are
 * made.
 *
 * A built-in role keeps its name and scope — they stand for an account type —
 * and School admin opens read-only, so the school always has someone in charge.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormSelect, useOnce } from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { saveRoleAction } from "../actions";
import {
  ACCESS,
  ACCESS_LABEL,
  ACCESS_ORDER,
  accessGroups,
  everything,
  ROLE_SCOPE,
  ROLE_SCOPE_LABEL,
  type AccessLevel,
  type RoleScope,
} from "../modules";
import type { RoleListItem } from "../types";

/** The colour each level reads in — quiet for none, strongest for admin. */
const TONE: Record<AccessLevel, string> = {
  none: "border-border bg-muted text-foreground",
  read: "border-info-foreground/40 bg-info-soft text-info-foreground",
  write: "border-success-foreground/40 bg-success-soft text-success-foreground",
  admin: "border-danger-soft bg-danger-soft text-danger-foreground",
};

/* Parents' own children is the app's built-in Parent role; a role written
   here is for staff. */
const SCOPE_OPTIONS = [
  ROLE_SCOPE.ALL,
  ROLE_SCOPE.ROOMS,
  ROLE_SCOPE.ASSIGNED,
  ROLE_SCOPE.NONE,
].map((value) => ({ value, label: ROLE_SCOPE_LABEL[value] }));

export function RoleSheet({
  role,
  copyOf,
  open,
  onOpenChange,
  onCopy,
  viewOnly = false,
}: {
  /** Shown for looking only — a written role with Read on Roles. */
  viewOnly?: boolean;
  /** The role being edited or looked at; `null` writes a new one. */
  role: RoleListItem | null;
  /** A role to start a new one from. */
  copyOf?: RoleListItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Start a new role from this one — offered on a built-in role. */
  onCopy?: (role: RoleListItem) => void;
}) {
  const queryClient = useQueryClient();
  /* Built in: shown for looking and copying, never changed — it is what a
     staff account reaches today, by the account type's own rules. */
  const builtIn = role?.is_system ?? false;
  const readOnly = viewOnly || builtIn;
  const source = role ?? copyOf ?? null;
  const groups = accessGroups();

  /* Mounted only while it is open, so the draft starts from the role every
     time rather than from whatever was last typed into it. */
  const [name, setName] = useState(
    role ? role.name : copyOf ? `${copyOf.name} (copy)` : "",
  );
  const [description, setDescription] = useState(source?.description ?? "");
  const [scope, setScope] = useState<RoleScope>(
    source && source.scope !== ROLE_SCOPE.OWN_CHILDREN
      ? source.scope
      : /* A new role reaches the children in its holder's rooms, as on the
           app — "assigned" reaches nobody until somebody is assigned. */
        ROLE_SCOPE.ROOMS,
  );
  const [access, setAccess] = useState<Record<string, AccessLevel>>(
    source?.access ?? everything(ACCESS.NONE),
  );
  const [error, setError] = useState<string | null>(null);

  const [save, saving] = useOnce(async () => {
    setError(null);
    if (!name.trim()) return setError("Name the role");
    if (!Object.values(access).some((level) => level !== ACCESS.NONE)) {
      return setError("A role with no access to anything cannot be used");
    }
    const result = await saveRoleAction({
      ...(role ? { id: role.id } : {}),
      name: name.trim(),
      description: description.trim(),
      scope,
      access,
    });
    if (!result.ok) return setError(result.error);
    toast.success(role ? "Role saved" : "Role created");
    void queryClient.invalidateQueries({ queryKey: ["roles"] });
    onOpenChange(false);
  });

  const setGroup = (keys: string[], level: AccessLevel) =>
    setAccess((now) => ({
      ...now,
      ...Object.fromEntries(keys.map((key) => [key, level])),
    }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[680px] data-[side=right]:sm:max-w-[680px]">
        <DialogHeader>
          <DialogTitle>
            {readOnly ? role?.name : role ? "Edit role" : "New role"}
          </DialogTitle>
          <DialogDescription>
            {builtIn
              ? "Built in — what every staff account reaches today. Make a copy to give somebody less."
              : readOnly
                ? "What this role can reach. Your role can look at roles but not change them."
                : "What it is called, which students it is about, and what it can reach."}
          </DialogDescription>
        </DialogHeader>

        {readOnly ? null : (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="role-name">
                Role name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="role-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Front desk"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="role-description">What it is for</Label>
              <Textarea
                id="role-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Answers the phone, signs children in and out."
              />
            </div>
          </>
        )}

        <div className="space-y-1.5">
          <Label>Students</Label>
          {readOnly ? (
            <p className="text-sm">{ROLE_SCOPE_LABEL[source!.scope]}</p>
          ) : (
            <FormSelect
              value={scope}
              onChange={(value) => setScope(value as RoleScope)}
              options={SCOPE_OPTIONS}
              className="w-full"
            />
          )}
          <p className="text-xs text-muted-foreground">
            Whose records this role works with, on every screen below.
          </p>
        </div>

        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-bold">What this role can reach</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Read looks, Write records, Admin also does what the office does —
              approvals and removals.
            </p>
          </div>

          {readOnly ? null : (
            <div className="flex gap-1.5">
              {ACCESS_ORDER.map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setAccess(everything(level))}
                  className="flex-1 rounded-control border border-border py-2 text-[12px] font-bold text-muted-foreground transition-colors hover:bg-muted"
                >
                  All: {ACCESS_LABEL[level]}
                </button>
              ))}
            </div>
          )}

          {groups.map(({ group, modules }) => {
            const keys = modules.map((m) => m.key);
            const shared = keys.every((k) => access[k] === access[keys[0]!])
              ? access[keys[0]!]
              : null;
            return (
              <section
                key={group}
                className="overflow-hidden rounded-control border border-border"
              >
                <div className="flex items-center gap-2 bg-muted/50 px-3 py-2">
                  <p className="min-w-0 flex-1 text-xs font-bold tracking-wide uppercase">
                    {group}
                  </p>
                  {readOnly || modules.length < 2 ? null : (
                    <div className="flex gap-1">
                      {ACCESS_ORDER.map((level) => (
                        <button
                          key={level}
                          type="button"
                          title={`Set every screen in ${group} to ${ACCESS_LABEL[level]}`}
                          onClick={() => setGroup(keys, level)}
                          className={cn(
                            "rounded-chip border px-2 py-0.5 text-[11px] font-bold transition-colors",
                            shared === level
                              ? TONE[level]
                              : "border-border bg-background text-muted-foreground hover:bg-muted",
                          )}
                        >
                          {ACCESS_LABEL[level]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <ul className="divide-y divide-border">
                  {modules.map((module) => {
                    const current = access[module.key] ?? ACCESS.NONE;
                    return (
                      <li
                        key={module.key}
                        className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-semibold">
                            {module.label}
                          </p>
                          {module.admin ? (
                            <p className="text-[11px] text-muted-foreground">
                              Admin: {module.admin}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex gap-1">
                          {ACCESS_ORDER.map((level) => {
                            const active = current === level;
                            return (
                              <button
                                key={level}
                                type="button"
                                disabled={readOnly}
                                onClick={() =>
                                  setAccess((now) => ({
                                    ...now,
                                    [module.key]: level,
                                  }))
                                }
                                aria-pressed={active}
                                aria-label={`${module.label}: ${ACCESS_LABEL[level]}`}
                                className={cn(
                                  "w-[74px] rounded-control border py-1.5 text-[11px] font-bold transition-colors disabled:cursor-default",
                                  active
                                    ? TONE[level]
                                    : "border-border text-muted-foreground enabled:hover:bg-muted",
                                  readOnly && !active && "opacity-40",
                                )}
                              >
                                {ACCESS_LABEL[level]}
                              </button>
                            );
                          })}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {readOnly ? "Close" : "Cancel"}
          </Button>
          {readOnly ? (
            onCopy && role ? (
              <Button onClick={() => onCopy(role)}>Make a copy</Button>
            ) : null
          ) : (
            <Button onClick={save} disabled={saving}>
              {role ? "Save changes" : "Create role"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
