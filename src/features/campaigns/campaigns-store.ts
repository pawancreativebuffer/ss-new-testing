"use client";

/**
 * Campaigns, sketched out before the backend exists.
 *
 * A campaign is one thing the school wants to say — an outing, a closure, a
 * reminder about fees — and the people it should reach: one family, one room,
 * every teacher, everybody. Written once, sent through whichever of the three
 * ways make sense.
 *
 * Nothing is sent and nothing is stored: this lives in memory for the length of
 * a session. There is no endpoint for it yet, and a mocked one would only have
 * to be unpicked when the real design is settled. The phone app carries the
 * same store.
 */
import { useCallback, useSyncExternalStore } from "react";

/** Who a campaign is for. */
export const AUDIENCE = {
  EVERYONE: "everyone",
  PARENTS: "parents",
  STAFF: "staff",
  ROOM: "room",
  /** One child — which in practice means both of that child's parents. */
  CHILD: "child",
  PARENT: "parent",
} as const;

export type AudienceKind = (typeof AUDIENCE)[keyof typeof AUDIENCE];

export const AUDIENCE_LABEL: Record<AudienceKind, string> = {
  everyone: "Everyone",
  parents: "All parents",
  staff: "Staff",
  room: "A room",
  child: "One child's parents",
  parent: "One parent",
};

/** How it goes out. A campaign can use more than one at a time. */
export const CHANNEL = {
  NOTIFICATION: "notification",
  EMAIL: "email",
  MESSAGE: "message",
} as const;

export type Channel = (typeof CHANNEL)[keyof typeof CHANNEL];

export const CHANNEL_LABEL: Record<Channel, string> = {
  notification: "Notification",
  email: "Email",
  message: "Message",
};

export interface Campaign {
  id: number;
  title: string;
  description: string;
  audience: AudienceKind;
  /** The room, child or parent chosen — only for those audiences. */
  targetId: number | null;
  /** What it says on screen: "October room", "Aditi", "Ravi Sharma". */
  targetName: string | null;
  channels: Channel[];
  /** `draft` until sending exists; nothing has left the portal. */
  status: "draft";
  createdAt: string;
}

let campaigns: Campaign[] = [];
let nextId = 1;

const listeners = new Set<() => void>();

function publish(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): Campaign[] {
  return campaigns;
}

type CampaignDraft = Omit<Campaign, "id" | "status" | "createdAt"> & {
  id?: number;
};

export function useCampaigns(): {
  campaigns: Campaign[];
  save: (campaign: CampaignDraft) => number;
  remove: (id: number) => void;
} {
  const list = useSyncExternalStore(subscribe, snapshot, snapshot);

  const save = useCallback((campaign: CampaignDraft) => {
    if (campaign.id) {
      campaigns = campaigns.map((existing) =>
        existing.id === campaign.id
          ? { ...existing, ...campaign, id: campaign.id as number }
          : existing,
      );
      publish();
      return campaign.id;
    }
    const id = nextId;
    nextId += 1;
    campaigns = [
      { ...campaign, id, status: "draft", createdAt: new Date().toISOString() },
      ...campaigns,
    ];
    publish();
    return id;
  }, []);

  const remove = useCallback((id: number) => {
    campaigns = campaigns.filter((campaign) => campaign.id !== id);
    publish();
  }, []);

  return { campaigns: list, save, remove };
}
