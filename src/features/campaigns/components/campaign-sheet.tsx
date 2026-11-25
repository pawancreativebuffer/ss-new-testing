"use client";

/**
 * Writing a campaign.
 *
 * What it says, who it is for, and how it should reach them. The three ways are
 * chosen together rather than separately: the same words go out as a
 * notification, an email and a message, and the school should not have to write
 * them three times.
 *
 * The rooms, children and parents are the school's real ones — a picker full of
 * made-up names would say nothing about whether this design works. Sending is
 * what does not exist yet.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";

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
import {
  mediaRoomOptionsAction,
  mediaStudentOptionsAction,
} from "@/features/media";
import { listParentsAction } from "@/features/parents";

import {
  AUDIENCE,
  AUDIENCE_LABEL,
  CHANNEL,
  CHANNEL_LABEL,
  useCampaigns,
  type AudienceKind,
  type Campaign,
  type Channel,
} from "../campaigns-store";

const AUDIENCES: AudienceKind[] = [
  AUDIENCE.EVERYONE,
  AUDIENCE.PARENTS,
  AUDIENCE.STAFF,
  AUDIENCE.ROOM,
  AUDIENCE.CHILD,
  AUDIENCE.PARENT,
];

const CHANNELS: Channel[] = [
  CHANNEL.NOTIFICATION,
  CHANNEL.EMAIL,
  CHANNEL.MESSAGE,
];

export function CampaignSheet({
  campaign,
  open,
  onOpenChange,
}: {
  /** The campaign being edited; `null` writes a new one. */
  campaign: Campaign | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { save } = useCampaigns();

  /* Mounted only while it is open, so the draft starts from the campaign. */
  const [title, setTitle] = useState(campaign?.title ?? "");
  const [description, setDescription] = useState(campaign?.description ?? "");
  const [audience, setAudience] = useState<AudienceKind>(
    campaign?.audience ?? AUDIENCE.EVERYONE,
  );
  const [targetId, setTargetId] = useState<string>(
    campaign?.targetId != null ? String(campaign.targetId) : "",
  );
  const [channels, setChannels] = useState<Channel[]>(
    campaign?.channels ?? [CHANNEL.NOTIFICATION],
  );
  const [error, setError] = useState<string | null>(null);

  const needsTarget =
    audience === AUDIENCE.ROOM ||
    audience === AUDIENCE.CHILD ||
    audience === AUDIENCE.PARENT;

  /* Only the list the chosen audience needs. */
  const rooms = useQuery({
    queryKey: ["campaigns", "rooms"],
    queryFn: () => mediaRoomOptionsAction(),
    enabled: audience === AUDIENCE.ROOM,
  });
  const students = useQuery({
    queryKey: ["campaigns", "students"],
    queryFn: () => mediaStudentOptionsAction(),
    enabled: audience === AUDIENCE.CHILD,
  });
  const parents = useQuery({
    queryKey: ["campaigns", "parents"],
    queryFn: () => listParentsAction({ page: 1, pageSize: 200 }),
    enabled: audience === AUDIENCE.PARENT,
  });

  const options: { value: string; label: string }[] =
    audience === AUDIENCE.ROOM
      ? (rooms.data ?? [])
      : audience === AUDIENCE.CHILD
        ? (students.data ?? [])
        : audience === AUDIENCE.PARENT
          ? (parents.data?.items ?? []).map((parent) => ({
              value: String(parent.id),
              label: parent.name ?? "Parent",
            }))
          : [];

  const targetName =
    options.find((option) => option.value === targetId)?.label ?? null;

  const toggleChannel = (channel: Channel) =>
    setChannels((now) =>
      now.includes(channel)
        ? now.filter((c) => c !== channel)
        : [...now, channel],
    );

  const [submit, isSaving] = useOnce(() => {
    if (!title.trim()) {
      setError("Give the campaign a title");
      return;
    }
    if (!description.trim()) {
      setError("Write what it should say");
      return;
    }
    if (needsTarget && !targetId) {
      setError(`Choose ${AUDIENCE_LABEL[audience].toLowerCase()}`);
      return;
    }
    if (channels.length === 0) {
      setError("Choose at least one way to send it");
      return;
    }

    save({
      ...(campaign ? { id: campaign.id } : {}),
      title: title.trim(),
      description: description.trim(),
      audience,
      targetId: needsTarget ? Number(targetId) : null,
      targetName: needsTarget ? targetName : null,
      channels,
    });
    onOpenChange(false);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {campaign ? "Edit campaign" : "New campaign"}
          </DialogTitle>
          <DialogDescription>
            What it says, who it is for, and how it reaches them.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label htmlFor="campaign-title">
            Title <span className="text-destructive">*</span>
          </Label>
          <Input
            id="campaign-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="School closed on Friday"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="campaign-message">
            Message <span className="text-destructive">*</span>
          </Label>
          <Textarea
            id="campaign-message"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Write what the school wants to say."
          />
        </div>

        <div className="space-y-2">
          <Label>
            Who it is for <span className="text-destructive">*</span>
          </Label>
          <div className="flex flex-wrap gap-1.5">
            {AUDIENCES.map((kind) => {
              const on = audience === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => {
                    setAudience(kind);
                    setTargetId("");
                  }}
                  aria-pressed={on}
                  className={cn(
                    "rounded-control border px-3 py-2 text-[12px] font-bold transition-colors",
                    on
                      ? "border-danger-soft bg-danger-soft text-danger-foreground"
                      : "border-border text-muted-foreground hover:bg-muted",
                  )}
                >
                  {AUDIENCE_LABEL[kind]}
                </button>
              );
            })}
          </div>

          {needsTarget ? (
            <FormSelect
              value={targetId}
              onChange={setTargetId}
              options={options}
              placeholder={
                rooms.isFetching || students.isFetching || parents.isFetching
                  ? "Loading…"
                  : `Choose ${AUDIENCE_LABEL[audience].toLowerCase()}`
              }
              className="w-full"
            />
          ) : null}
        </div>

        <div className="space-y-2">
          <Label>
            How it goes out <span className="text-destructive">*</span>
          </Label>
          <ul className="space-y-2">
            {CHANNELS.map((channel) => {
              const on = channels.includes(channel);
              return (
                <li key={channel}>
                  <button
                    type="button"
                    onClick={() => toggleChannel(channel)}
                    aria-pressed={on}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-control border px-3.5 py-2.5 text-left transition-colors",
                      on
                        ? "border-success-foreground/40 bg-success-soft"
                        : "border-border hover:bg-muted",
                    )}
                  >
                    <span className="flex-1 text-[14px] font-bold">
                      {CHANNEL_LABEL[channel]}
                    </span>
                    {on ? (
                      <Check className="size-4 text-success-foreground" />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={isSaving}>
            {campaign ? "Save changes" : "Create campaign"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
