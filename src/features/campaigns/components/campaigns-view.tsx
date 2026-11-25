"use client";

/**
 * Campaigns — one thing the school wants to say, and everyone it should reach.
 *
 * A closure, an outing, a reminder about fees: written once, aimed at a family,
 * a room, the staff or the whole school, and sent as a notification, an email,
 * a message, or all three.
 *
 * Nothing is sent yet. The page says so at the top rather than leaving somebody
 * to find out after they have written to three hundred families.
 */
import { useState } from "react";
import { Megaphone, Pencil, Plus, Trash2 } from "lucide-react";

import { ROLE } from "@/config/constants";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/shared/ui";
import { EmptyState } from "@/shared/ui/empty-state";
import { PageHeader } from "@/shared/ui/page-header";
import { UnderDevelopment } from "@/shared/ui/under-development";

import {
  AUDIENCE_LABEL,
  CHANNEL_LABEL,
  useCampaigns,
  type Campaign,
} from "../campaigns-store";
import { CampaignSheet } from "./campaign-sheet";

/** "All parents" or "A room · October room" — who this one is for. */
function audienceLine(campaign: Campaign): string {
  const who = AUDIENCE_LABEL[campaign.audience];
  return campaign.targetName ? `${who} · ${campaign.targetName}` : who;
}

export function CampaignsView() {
  const { user } = useAuth();
  /* The office writes campaigns; the staff read what has gone out. */
  const canWrite = user?.role === ROLE.SCHOOL_ADMIN;

  const { campaigns, remove } = useCampaigns();
  const [editing, setEditing] = useState<Campaign | null>(null);
  const [isWriting, setIsWriting] = useState(false);
  const [removing, setRemoving] = useState<Campaign | null>(null);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Campaigns"
        description="Announcements to families, rooms or the whole school."
        actions={
          canWrite ? (
            <Button
              onClick={() => {
                setEditing(null);
                setIsWriting(true);
              }}
            >
              <Plus className="size-4" /> New campaign
            </Button>
          ) : undefined
        }
      />

      <UnderDevelopment />

      {campaigns.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No campaigns yet"
          description="Write one, choose who it is for, and how it should reach them."
        />
      ) : (
        <ul className="space-y-2.5">
          {campaigns.map((campaign) => (
            <li
              key={campaign.id}
              className="rounded-card-sm border border-border px-4 py-3.5"
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-[14px] font-bold">
                      {campaign.title}
                    </p>
                    <span className="rounded-chip bg-warning-soft px-2 py-1 text-[12px] font-bold text-warning-foreground">
                      DRAFT
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {campaign.description}
                  </p>
                  <p className="mt-2 text-[12px] font-bold">
                    {audienceLine(campaign)}
                  </p>
                </div>

                {canWrite ? (
                  <>
                    <Button
                      variant="soft-success"
                      size="icon"
                      className="size-8 shrink-0 rounded-chip"
                      title="Edit"
                      aria-label={`Edit ${campaign.title}`}
                      onClick={() => {
                        setEditing(campaign);
                        setIsWriting(true);
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      variant="soft-danger"
                      size="icon"
                      className="size-8 shrink-0 rounded-chip"
                      title="Remove"
                      aria-label={`Remove ${campaign.title}`}
                      onClick={() => setRemoving(campaign)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </>
                ) : null}
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5">
                {campaign.channels.map((channel) => (
                  <span
                    key={channel}
                    className="rounded-chip bg-success-soft px-2 py-1 text-[12px] font-bold text-success-foreground"
                  >
                    {CHANNEL_LABEL[channel]}
                  </span>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}

      {isWriting ? (
        <CampaignSheet
          campaign={editing}
          open
          onOpenChange={(open) => {
            setIsWriting(open);
            if (!open) setEditing(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remove this campaign?"
        description="It has not been sent to anybody, so nothing else changes."
        confirmLabel="Remove campaign"
        destructive
        onConfirm={() => {
          if (removing) remove(removing.id);
          setRemoving(null);
        }}
      />
    </div>
  );
}
