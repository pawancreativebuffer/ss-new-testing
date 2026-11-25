"use client";

/**
 * The chat side of a kid's School/Office group (legacy `ConversationController` detail). Opening it
 * `firstOrCreate`s the group + auto-roster (admins, parents, room teachers), exposes a per-parent
 * public/private toggle, and renders the Firestore-backed thread (group chat or a parent's private
 * thread). Used inside the Parent Messaging row dialog.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useOnce } from "@/shared/ui";
import { ChatThread } from "@/features/messaging";

import { openGroupAction, setConversationTypeAction } from "../actions";
import type { ChatType } from "../types";

export function ConversationChatPanel({
  kidId,
  chatType,
}: {
  kidId: number;
  chatType: ChatType;
}) {
  const queryClient = useQueryClient();
  const [privateConvId, setPrivateConvId] = useState<string | null>(null);

  const { data: group } = useQuery({
    queryKey: ["conversations", "group", kidId, chatType],
    queryFn: () => openGroupAction(kidId, chatType),
  });

  /* A second press would ask for a second private thread with the same
     parent, so the switches wait together until the first answer is back. */
  const [onTogglePrivate, isToggling] = useOnce(
    async (parentId: number, makePrivate: boolean) => {
      if (!group) return;
      const res = await setConversationTypeAction({
        group_id: group.group_id,
        parent_id: parentId,
        convo_type: makePrivate ? 1 : 0,
      });
      if (res.ok) {
        await queryClient.invalidateQueries({
          queryKey: ["conversations", "group", kidId, chatType],
        });
      } else {
        toast.error(res.error);
      }
    },
  );

  const activeThread =
    privateConvId != null
      ? ({ kind: "conversation", docId: privateConvId } as const)
      : ({ kind: "group", docId: group?.group_uuid ?? null } as const);

  return (
    <div className="flex min-h-0 flex-col">
      {group ? (
        <div className="space-y-2 border-b pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {group.admins.map((a) => (
              <Badge key={`a-${a.id}`}>{a.name ?? "Admin"}</Badge>
            ))}
            {group.teachers.map((t) => (
              <Badge key={`t-${t.id}`} variant="secondary">
                {t.name ?? "Staff"}
              </Badge>
            ))}
          </div>
          {group.parents.length > 0 ? (
            <div className="space-y-1.5 rounded-md border p-2">
              {group.parents.map((p) => (
                <div
                  key={`p-${p.id}`}
                  className="flex items-center justify-between gap-3 text-sm"
                >
                  <span>{p.name ?? "Parent"}</span>
                  <div className="flex items-center gap-2">
                    <Label
                      htmlFor={`priv-${p.id}`}
                      className="text-xs text-muted-foreground"
                    >
                      Private
                    </Label>
                    <Switch
                      id={`priv-${p.id}`}
                      checked={p.is_private}
                      onCheckedChange={(v) => onTogglePrivate(p.id, v)}
                      disabled={isToggling}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant={privateConvId == null ? "default" : "outline"}
              onClick={() => setPrivateConvId(null)}
            >
              Group chat
            </Button>
            {group.conversations.map((c) => (
              <Button
                key={c.conversation_id}
                size="sm"
                variant={
                  privateConvId === c.conversation_id ? "default" : "outline"
                }
                onClick={() => setPrivateConvId(c.conversation_id ?? null)}
              >
                {c.parent_name ?? "Parent"} (private)
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      <ChatThread
        key={`${activeThread.kind}-${activeThread.docId ?? "none"}`}
        kind={activeThread.kind}
        docId={activeThread.docId}
        className="mt-3 h-[24rem]"
      />
    </div>
  );
}
