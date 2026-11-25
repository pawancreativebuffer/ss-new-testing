"use client";

/**
 * Staff-group chat in a dialog — opened from a Group Messages row. Shows the group's members
 * (admins auto-included; teachers removable) and the Firestore-backed staff-group chat thread.
 */
import { useTransition } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { toast } from "sonner";

import { OFFICE_ROLES, type Role } from "@/config/constants";
import { useAuth } from "@/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { useOnce } from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";
import { ChatThread } from "@/features/messaging";

import { removeStaffMembersAction } from "../actions";
import type { StaffGroupItem } from "../types";

export function StaffGroupChatDialog({
  group,
  onOpenChange,
}: {
  group: StaffGroupItem | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { user } = useAuth();
  /* Taking somebody out of a group is the office's — the X is theirs. */
  const isOffice = OFFICE_ROLES.includes(user?.role as Role);
  const queryClient = useQueryClient();
  const [isRemoving, start] = useTransition();

  const onRemoveMember = (staffId: number) => {
    if (!group) return;
    start(async () => {
      const res = await removeStaffMembersAction(group.id, {
        member_ids: [staffId],
      });
      if (res.ok)
        await queryClient.invalidateQueries({ queryKey: ["staff-groups"] });
      else toast.error(res.error);
    });
  };

  /*
   * One X, one removal.
   *
   * The X carried no pending state at all, so on a slow connection the same
   * member was sent twice. The ref holds from the first press; the transition's
   * flag then takes the X out of reach until the group comes back.
   */
  const [removeMember] = useOnce(onRemoveMember);

  return (
    <Dialog open={group != null} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[34rem] flex-col gap-0 p-0">
        <DialogHeader className="space-y-2 border-b p-3">
          <DialogTitle className="text-sm">
            {group?.name ?? "Group"}
          </DialogTitle>
          <div className="flex flex-wrap gap-1.5">
            {group?.members.map((m) => (
              <Badge
                key={`${m.role}-${m.staff_id}`}
                variant={m.is_admin ? "default" : "secondary"}
                className="gap-1"
              >
                {m.name ?? "—"}
                {m.is_admin ? (
                  <span className="opacity-70">(Admin)</span>
                ) : isOffice ? (
                  <button
                    type="button"
                    title="Remove"
                    onClick={() => removeMember(m.staff_id)}
                    disabled={isRemoving}
                    className="ml-0.5"
                  >
                    <X className="size-3" />
                  </button>
                ) : null}
              </Badge>
            ))}
          </div>
        </DialogHeader>

        <ChatThread
          key={group?.id}
          kind="staffGroup"
          docId={group?.conversation_id ?? null}
          className="flex-1"
        />
      </DialogContent>
    </Dialog>
  );
}
