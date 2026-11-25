"use client";

/**
 * The left half of the chat flow — search, filter chips, and the chat list.
 *
 * The same list the mobile app shows, from the same `listChats` service: one
 * place decides which chats and which chips a role gets. Working it out
 * separately on the web would one day give the two surfaces different answers.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  GraduationCap,
  Loader2,
  MessageSquarePlus,
  Search,
  Users,
  UsersRound,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { chatListAction } from "../chat-flow.actions";
import type { ChatKind, ChatListRow } from "../services/chat-list.service";

/** Each kind of group chat has its own icon and colour, so the list reads at a glance. */
const GROUP_LOOK: Partial<
  Record<ChatKind, { Icon: typeof Users; className: string }>
> = {
  school: { Icon: GraduationCap, className: "bg-indigo-100 text-indigo-600" },
  office: { Icon: Building2, className: "bg-amber-100 text-amber-700" },
  group: { Icon: UsersRound, className: "bg-teal-100 text-teal-700" },
};

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * Today's clock time, "Yesterday" for yesterday, a weekday name this week, and
 * a date beyond that.
 *
 * One format for everything is no good: repeating the date on today's messages
 * wastes space, and a clock time alone on an old message does not say when the
 * conversation happened.
 */
function listTime(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startOfThat = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
  const days = Math.round((startOfToday - startOfThat) / 86_400_000);

  if (days <= 0) {
    const h = date.getHours();
    const m = String(date.getMinutes()).padStart(2, "0");
    return `${h % 12 || 12}:${m} ${h < 12 ? "AM" : "PM"}`;
  }
  if (days === 1) return "Yesterday";
  // 6, not 7 — on the seventh day the weekday name is today's again, and
  // "Monday" would no longer say whether it means today or last week.
  if (days < 7) return WEEKDAYS[date.getDay()] ?? "";
  const year =
    date.getFullYear() === now.getFullYear() ? "" : `, ${date.getFullYear()}`;
  return `${MONTHS[date.getMonth()]} ${date.getDate()}${year}`;
}

function initialsOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}

export interface ChatListPanelProps {
  activeChat: string | null;
  onSelect: (chat: ChatListRow) => void;
  /** Absent when the person may not start a chat — the button is not shown. */
  onNewMessage?: () => void;
  className?: string;
}

export function ChatListPanel({
  activeChat,
  onSelect,
  onNewMessage,
  className,
}: ChatListPanelProps) {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");

  /**
   * The list loads once — no timer after that.
   *
   * The socket says when something changed, and only then does this query run
   * again (see `useChatSocket` in `chat-flow-view`). There used to be a 10-20
   * second poll here that read ~108 Firestore documents, mostly to hear
   * "nothing new" — one user with one open screen burned the whole day's quota
   * in an hour.
   */
  const { data, isLoading } = useQuery({
    queryKey: ["chat-flow", "list"],
    queryFn: chatListAction,
  });

  const result = data?.ok ? data.data : null;
  const filters = result?.filters ?? [];

  const visible = useMemo(() => {
    const chats = result?.chats ?? [];
    const query = search.trim().toLowerCase();
    return chats.filter((chat) => {
      if (filter !== "all") {
        // Room chips match on the room, every other chip on the chat's kind.
        const matches = filter.startsWith("room:")
          ? String(chat.room_id ?? "") === filter.slice("room:".length)
          : chat.kind === filter;
        if (!matches) return false;
      }
      if (!query) return true;
      return (
        chat.title.toLowerCase().includes(query) ||
        (chat.last_message ?? "").toLowerCase().includes(query)
      );
    });
  }, [result, filter, search]);

  return (
    <div className={cn("flex h-full flex-col", className)}>
      <div className="flex items-center gap-2 border-b p-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search chats"
            className="pl-9"
            aria-label="Search chats"
          />
        </div>
        {onNewMessage ? (
          <Button
            size="icon"
            onClick={onNewMessage}
            aria-label="New message"
            title="New message"
          >
            <MessageSquarePlus className="size-4" />
          </Button>
        ) : null}
      </div>

      {filters.length > 0 ? (
        <div className="flex gap-1.5 overflow-x-auto border-b px-3 py-2">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors",
                filter === f.key
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:bg-muted/70",
              )}
              aria-pressed={filter === f.key}
            >
              {f.label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading chats…
          </div>
        ) : visible.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">
            {data && !data.ok
              ? data.error
              : search
                ? `No chat matches “${search}”.`
                : "No chats yet."}
          </p>
        ) : (
          <ul className="divide-y">
            {visible.map((chat) => {
              const look = chat.is_group ? GROUP_LOOK[chat.kind] : undefined;
              const Icon = look?.Icon ?? Users;
              const unread = chat.status === "unread";
              return (
                <li key={chat.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(chat)}
                    className={cn(
                      "flex w-full items-start gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/60",
                      activeChat === chat.id && "bg-muted",
                    )}
                    aria-current={activeChat === chat.id ? "true" : undefined}
                  >
                    {chat.is_group ? (
                      <span
                        className={cn(
                          "flex size-10 shrink-0 items-center justify-center rounded-full",
                          look?.className ?? "bg-indigo-100 text-indigo-600",
                        )}
                      >
                        <Icon className="size-5" />
                      </span>
                    ) : (
                      <Avatar className="size-10 shrink-0">
                        <AvatarImage
                          src={chat.image_url ?? undefined}
                          alt={chat.title}
                        />
                        <AvatarFallback>
                          {initialsOf(chat.title)}
                        </AvatarFallback>
                      </Avatar>
                    )}

                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate text-sm",
                            unread ? "font-bold" : "font-medium",
                          )}
                        >
                          {chat.title}
                        </span>
                        <span className="shrink-0 text-[12px] text-muted-foreground">
                          {listTime(chat.last_activity)}
                        </span>
                      </span>

                      {/* The sender and their message form one paragraph —
                          on two separate lines every row was equally tall, even
                          for short messages. */}
                      {chat.last_sender || chat.last_message ? (
                        // No `block` here — it and `line-clamp-2` both set
                        // `display`, and it overrides the clamp so the clamp
                        // never applies. The clamp makes its own box.
                        <span className="mt-0.5 line-clamp-2 text-xs">
                          {chat.last_sender ? (
                            <span className="font-medium text-primary">
                              {chat.last_sender}
                              {chat.last_message ? ": " : ""}
                            </span>
                          ) : null}
                          <span className="text-muted-foreground">
                            {chat.last_message}
                          </span>
                        </span>
                      ) : null}
                    </span>

                    {unread ? (
                      <span
                        className={cn(
                          "mt-1 flex h-5 shrink-0 items-center justify-center rounded-full bg-primary text-[12px] font-bold text-primary-foreground",
                          // Perfectly round on a single digit; it widens from two.
                          chat.unread_count > 9 ? "min-w-5 px-1.5" : "w-5",
                        )}
                      >
                        {chat.unread_count > 99
                          ? "99+"
                          : chat.unread_count > 0
                            ? chat.unread_count
                            : ""}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
