"use client";

/**
 * Popups in the top-right corner, the way a phone shows a push.
 *
 * The portal had none: a note waiting for approval, a document sent to staff,
 * the "you have pending messages" reminder all landed in the bell, and the bell
 * only learned of them when the page was reloaded or a minute had passed. The
 * office works in this page all day and was told about nothing as it happened.
 *
 * Two sources. Notifications are rows in MySQL, so the newest id is asked for
 * every fifteen seconds while the tab is in front — a single indexed read, not
 * Firestore. Messages also arrive on the chat socket, which says who wrote the
 * last message, so they are raised the moment they land and their bell row is
 * not raised again. On the messages screen itself the chat is already on screen, so it is
 * left to show them there.
 */
import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { useAuth } from "@/providers/auth-provider";
import { socketTokenAction } from "@/features/messaging/chat-flow.actions";
import { MESSAGE_KIND } from "@/features/messaging/lib/message-notification";
import {
  useChatSocket,
  type ChatChangedEvent,
} from "@/features/messaging/use-chat-socket";

import { markSeenAction, recentNotificationsAction } from "../actions";
import { notificationHref } from "../lib/notification-link";
import type { NotificationItem } from "../types";

/** The corner these popups use — kept apart from the "Saved" toasts below. */
export const ALERTS_TOASTER = "alerts";

const CHECK_EVERY_MS = 15_000;

/** More than this at once is one popup with a count, not a wall of them. */
const MAX_POPUPS = 3;

/**
 * How recent a message must be to be raised when its chat is first heard of.
 * The socket also announces older chats (a reaction, a reconnect), and those
 * are not news.
 */
const FRESH_MS = 2 * 60_000;

export function LiveAlerts() {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const lastId = useRef<number | null>(null);
  const pathRef = useRef(pathname);
  const counts = useRef(new Map<string, number>());
  /* Chats a popup was just shown for from the socket, by when — so the same
     message's bell row does not pop up a second time. */
  const raised = useRef(new Map<string, number>());

  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    let alive = true;
    let busy = false;

    /*
     * A message is raised once. It arrives on the socket first; its bell row
     * pops up only if the socket did not raise it (not deployed, or the
     * connection was down), and never on the messages screen, where the chat
     * itself is showing.
     */
    const worthRaising = (item: NotificationItem) => {
      if (item.data?.kind !== MESSAGE_KIND) return true;
      if (pathRef.current?.startsWith(ROUTES.schoolAdmin.messages))
        return false;
      const chat = typeof item.data.chat === "string" ? item.data.chat : null;
      const at = chat ? raised.current.get(chat) : undefined;
      return !(at && Date.now() - at < 2 * CHECK_EVERY_MS);
    };

    const show = (all: NotificationItem[]) => {
      const items = all.filter(worthRaising);
      if (items.length === 0) return;
      if (items.length > MAX_POPUPS) {
        toast(`You have ${items.length} new notifications`, {
          toasterId: ALERTS_TOASTER,
          action: {
            label: "View",
            onClick: () => router.push(ROUTES.schoolAdmin.notifications),
          },
        });
        return;
      }
      // Oldest first, so the newest ends up on top of the stack.
      for (const item of [...items].reverse()) {
        const href = notificationHref(item.data);
        toast(item.title ?? "New notification", {
          toasterId: ALERTS_TOASTER,
          description: item.body ?? undefined,
          duration: 8000,
          action: href
            ? {
                label: "Open",
                onClick: () => {
                  void markSeenAction(item.id).then(() =>
                    queryClient.invalidateQueries({
                      queryKey: ["notifications"],
                    }),
                  );
                  router.push(href);
                },
              }
            : undefined,
        });
      }
    };

    const check = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const first = lastId.current == null;
        const result = await recentNotificationsAction(lastId.current);
        if (!alive) return;
        lastId.current = Math.max(lastId.current ?? 0, result.latestId);
        // The first answer only sets the mark — nothing already there pops up.
        if (!first && result.items.length > 0) {
          show(result.items);
          void queryClient.invalidateQueries({ queryKey: ["notifications"] });
        }
      } catch {
        // A missed check is caught up by the next one.
      } finally {
        busy = false;
      }
    };

    void check();
    const timer = setInterval(() => void check(), CHECK_EVERY_MS);
    const onVisible = () => {
      if (!document.hidden) void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [queryClient, router]);

  // The same token the chat screens use; one socket for the whole page.
  const { data: tokenResult } = useQuery({
    queryKey: ["chat-socket-token"],
    queryFn: socketTokenAction,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  useChatSocket(
    tokenResult?.ok ? tokenResult.data.token : null,
    (event: ChatChangedEvent) => {
      const previous = counts.current.get(event.doc_id);
      counts.current.set(event.doc_id, event.message_count);

      if (!user || event.sender_id == null) return;
      if (event.sender_id === user.id) return;
      // Only a new message — not a reaction, not the same count again.
      if (previous != null && event.message_count <= previous) return;
      if (previous == null) {
        const at = event.last_activity ? Date.parse(event.last_activity) : 0;
        if (!at || Date.now() - at > FRESH_MS) return;
      }
      if (pathRef.current?.startsWith(ROUTES.schoolAdmin.messages)) return;

      raised.current.set(event.doc_id, Date.now());
      toast(`New message from ${event.sender_name ?? "someone"}`, {
        toasterId: ALERTS_TOASTER,
        duration: 8000,
        action: {
          label: "Open",
          onClick: () => router.push(ROUTES.schoolAdmin.messages),
        },
      });
    },
  );

  return null;
}
