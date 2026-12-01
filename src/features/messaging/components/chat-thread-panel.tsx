"use client";

/**
 * The right half of the chat flow — the open chat.
 *
 * Header, the strip of a child's chats (All | parent names), messages, and the
 * composer. The same `getThread` service the app uses, so the ticks, the edit
 * window and who may read what stay identical on both surfaces.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Check,
  CheckCheck,
  Clock,
  CornerUpLeft,
  GraduationCap,
  Loader2,
  MessagesSquare,
  Paperclip,
  Pencil,
  Send,
  Trash2,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { isImageFile, isVideoFile } from "@/lib/media";
import { uploadToS3 } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { LoadingImage } from "@/shared/ui/loading-image";
import { UPLOAD_ACCEPT } from "@/shared/upload-limits";

import {
  chatThreadAction,
  deleteChatMessageAction,
  editChatMessageAction,
  reactToChatMessageAction,
  sendChatMessageAction,
} from "../chat-flow.actions";
import type { ThreadMessage } from "../services/chat-thread.service";

/**
 * One-tap reactions — a full emoji keyboard would be too much here.
 *
 * A person can have only one reaction per message: picking a new one drops the
 * old, and picking the same one removes it. The rule is enforced on the server,
 * so all this has to do is show which one is currently set.
 */
const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "🙏", "👏"];

const KIND_LOOK: Record<string, { Icon: typeof Users; className: string }> = {
  school: { Icon: GraduationCap, className: "bg-indigo-100 text-indigo-600" },
  office: { Icon: Building2, className: "bg-amber-100 text-amber-700" },
  group: { Icon: UsersRound, className: "bg-teal-100 text-teal-700" },
};

function clockTime(value: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${h % 12 || 12}:${m} ${h < 12 ? "AM" : "PM"}`;
}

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

/** Din ka separator — "Today" / "Yesterday" / "Jun 30". */
function dayLabel(value: string | null): string {
  if (!value) return "Earlier";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Earlier";
  const now = new Date();
  const days = Math.round(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
      new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) /
      86_400_000,
  );
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** What one send carries — read from the composer before it is cleared. */
interface SendVars {
  text: string;
  file: File | null;
  /** The id of the message being answered — the server builds the quote. */
  replyTo: ThreadMessage | null;
}

/**
 * One line describing a quoted message.
 *
 * Text wins when there is any; otherwise the attachment is named by kind, the
 * way the old app words it — an empty quote bar says nothing to the reader.
 */
function quotePreview(quote: NonNullable<ThreadMessage["reply_to"]>): string {
  const text = quote.text?.trim();
  if (text) return text;
  if (quote.file_type === "image") return "Photo";
  if (quote.file_type === "video") return "Video";
  if (quote.file_type === "audio") return "Audio";
  if (quote.file_url) {
    return decodeURIComponent(quote.file_url.split("/").pop() ?? "Attachment");
  }
  return "Message";
}

/**
 * The cached chat list, as far as this file reads it.
 *
 * Only the fields the badge depends on — the list panel owns the rest.
 */
type ChatListQueryData =
  | {
      ok: true;
      data: {
        chats: {
          id: string;
          status: "unread" | "seen" | "delivered" | "none";
          unread_count: number;
        }[];
      };
    }
  | { ok: false; error: string }
  | undefined;

/** Marks a bubble that has not been acknowledged by the server yet. */
const PENDING_PREFIX = "pending-";

/**
 * What to call an attachment in a bubble.
 *
 * A sent one is named by the end of its url. One still going up is a `blob:`
 * the browser made, whose url is a uuid and says nothing — so the file's own
 * name is carried on the end of it, and read back from there.
 */
/**
 * What was sent, shown as what it is.
 *
 * Everything used to be a link with a file name on it, so a photograph sent
 * from the phone — where it is drawn in the bubble — arrived on the web as
 * "IMG_0421.jpg". A picture is a picture here too now; a video plays; anything
 * else is still a link, which is all a spreadsheet can usefully be.
 */
function MessageAttachment({
  url,
  progress = null,
}: {
  url: string;
  /**
   * How far this file has got, 0–1, while it is still going up.
   *
   * Drawn over the picture itself. A bar above the thread asked the reader to
   * watch one place while looking at another; the thing being sent is right
   * here.
   */
  progress?: number | null;
}) {
  // A file still going up is a `blob:` with the real name on the end of it.
  const name = attachmentLabel(url);
  const sending = progress != null && progress < 1;

  if (isImageFile(name) || isImageFile(url)) {
    const picture = (
      <span className="relative mb-1 block w-fit">
        <LoadingImage
          src={url}
          alt={name}
          fit="natural"
          className="max-h-72 max-w-[18rem] overflow-hidden rounded-card-sm"
          imageClassName="object-contain"
        />
        {sending ? (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-card-sm bg-black/45">
            <span className="text-sm font-bold text-white tabular-nums">
              {Math.round(progress * 100)}%
            </span>
            <span className="h-1 w-28 overflow-hidden rounded-full bg-white/35">
              <span
                className="block h-full bg-white transition-[width] duration-200"
                style={{ width: `${Math.max(4, Math.round(progress * 100))}%` }}
              />
            </span>
          </span>
        ) : null}
      </span>
    );

    // While it is going up there is nothing to open yet.
    if (sending) return picture;
    return (
      <a href={url} target="_blank" rel="noreferrer" className="block w-fit">
        {picture}
      </a>
    );
  }

  if (isVideoFile(name) || isVideoFile(url)) {
    return (
      <video
        src={url}
        controls
        className="mb-1 max-h-72 max-w-[18rem] rounded-card-sm bg-black object-contain"
      />
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="mb-1 flex items-center gap-1.5 text-xs underline underline-offset-2"
    >
      <Paperclip className="size-3.5" />
      {name}
    </a>
  );
}

function attachmentLabel(url: string): string {
  const hash = url.indexOf("#");
  const name = hash === -1 ? (url.split("/").pop() ?? "") : url.slice(hash + 1);
  try {
    return decodeURIComponent(name) || "Attachment";
  } catch {
    return name || "Attachment";
  }
}

/** The tick on your own message — one = sent, two = read, blue = read by everyone. */
function StatusTick({ status }: { status: ThreadMessage["status"] }) {
  if (status === "seen")
    return <CheckCheck className="size-3.5 text-sky-200" />;
  if (status === "delivered") return <CheckCheck className="size-3.5" />;
  return <Check className="size-3" />;
}

export interface ChatThreadPanelProps {
  chat: string | null;
  /** doc_id → { userId: name } — who is typing right now. */
  typingBy?: Record<string, Record<number, string>>;
  onTyping?: (collection: string, docId: string, isTyping: boolean) => void;
  /** The name from the list — so the header is not empty until the thread arrives. */
  fallbackTitle?: string;
  onOpenChat: (chat: string) => void;
  className?: string;
}

/**
 * NOTE: the parent renders this with `key={chat}`.
 *
 * So changing chat rebuilds the whole component and an unfinished draft or an
 * in-progress edit is dropped by itself — neither has to be cleared by hand in
 * an effect, which would always be one render behind.
 */
export function ChatThreadPanel({
  chat,
  typingBy,
  onTyping,
  fallbackTitle,
  onOpenChat,
  className,
}: ChatThreadPanelProps) {
  const { user } = useAuth();
  /* A written role with Read on Messages reads; sending is Write. */
  const canWrite = useCan("messages", "write") ?? true;
  /* Deleting a message is Admin on Messages for a written role. */
  const canDelete = useCan("messages", "admin") ?? true;
  const queryClient = useQueryClient();
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<ThreadMessage | null>(null);

  /**
   * The thread is fetched once — no timer.
   *
   * The socket sends that chat's document id; `chat-flow-view` matches it and
   * reruns this query. There used to be a 15-20 second poll here that read ~54
   * documents every time, whether anything arrived or not.
   */
  const { data, isLoading } = useQuery({
    queryKey: ["chat-flow", "thread", chat],
    queryFn: () => chatThreadAction(chat as string),
    enabled: Boolean(chat),
    // Keep showing the old thread until the new one arrives — otherwise every
    // new message would blank the screen and refill it.
    placeholderData: (previous) => previous,
  });

  const thread = data?.ok ? data.data : null;

  /**
   * Opening a chat reads it — so nothing should still show its dot.
   *
   * The strip's dots live in whichever chat was on screen when the message
   * arrived, not in the chat that received it. Opening a parent's tab clears it
   * on the server (`getThread` marks it seen), but the thread the user came from
   * still holds the cached tab with its bump, and going back showed a dot for a
   * message already read.
   *
   * So the dot is cleared wherever it is held, keyed on the document just
   * opened. Nothing is fetched — this only agrees with what the server has
   * already been told.
   */
  const openedDocId = thread?.doc_id ?? null;
  useEffect(() => {
    if (!openedDocId) return;
    queryClient.setQueriesData<Awaited<ReturnType<typeof chatThreadAction>>>(
      { queryKey: ["chat-flow", "thread"] },
      (result) => {
        if (!result?.ok) return result;
        // Returning the same object when nothing changes keeps React still.
        if (
          !result.data.tabs.some(
            (t) => t.doc_id === openedDocId && t.unread > 0,
          )
        ) {
          return result;
        }
        return {
          ...result,
          data: {
            ...result.data,
            tabs: result.data.tabs.map((t) =>
              t.doc_id === openedDocId ? { ...t, unread: 0 } : t,
            ),
          },
        };
      },
    );
  }, [openedDocId, queryClient]);

  /**
   * The throttle on sending "typing".
   *
   * Sending on every keystroke would flood the server for nothing; once every 3
   * seconds is enough because the recipient's indicator lasts 5. On a pause a
   * separate "stop" is sent, so the indicator clears as soon as typing stops
   * rather than 5 seconds later.
   */
  const lastTypingAt = useRef(0);
  const typingStopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (typingStopTimer.current) clearTimeout(typingStopTimer.current);
    },
    [],
  );

  const signalTyping = () => {
    const docId = thread?.doc_id;
    if (!docId || !onTyping || !thread) return;
    const collection = thread.collection;
    const now = Date.now();
    if (now - lastTypingAt.current > 3000) {
      lastTypingAt.current = now;
      onTyping(collection, docId, true);
    }
    if (typingStopTimer.current) clearTimeout(typingStopTimer.current);
    typingStopTimer.current = setTimeout(() => {
      lastTypingAt.current = 0;
      onTyping(collection, docId, false);
    }, 3000);
  };

  const typingNames = thread?.doc_id
    ? Object.values(typingBy?.[thread.doc_id] ?? {})
    : [];
  /**
   * Opening a chat clears its badge in the list.
   *
   * The server marks the chat seen while building the thread, but nothing told
   * the list — so the red count sat there next to a conversation the user was
   * reading. The row is corrected in place rather than refetching the list,
   * which costs about 108 Firestore reads; the exact tick comes back on the
   * list's next natural refresh.
   *
   * Only an `unread` row is touched. That status means "messages I have not
   * read", so it is the one thing reading the chat actually changes.
   */
  useEffect(() => {
    if (!chat || !data?.ok) return;
    queryClient.setQueriesData<ChatListQueryData>(
      { queryKey: ["chat-flow", "list"] },
      (result) => {
        if (!result?.ok) return result;
        if (
          !result.data.chats.some(
            (row) => row.id === chat && row.status === "unread",
          )
        ) {
          return result;
        }
        return {
          ...result,
          data: {
            ...result.data,
            chats: result.data.chats.map((row) =>
              row.id === chat && row.status === "unread"
                ? { ...row, unread_count: 0, status: "delivered" as const }
                : row,
            ),
          },
        };
      },
    );
  }, [chat, data, queryClient]);

  /**
   * Messages that have been typed but not yet acknowledged by the server.
   *
   * Sending used to wait for the round trip and a full thread refetch before
   * anything appeared, so the message sat invisible for a moment while the
   * composer stayed full. The bubble is shown at once instead and replaced by
   * the server's copy when it lands — the same thing the app does.
   */
  const [pending, setPending] = useState<ThreadMessage[]>([]);
  /* How far the file on a pending bubble has got, 0–1 — drawn on the bubble. */
  const [uploads, setUploads] = useState<Record<string, number>>({});
  /** The message the composer is currently answering. */
  const [replying, setReplying] = useState<ThreadMessage | null>(null);
  const pendingSeq = useRef(0);
  /** The bubble the upload in flight belongs to. */
  const sendingId = useRef<string | null>(null);
  /** True from the instant a send is handed over until the server answers. */
  const sendInFlight = useRef(false);

  const messages = useMemo(
    () => [...(thread?.messages ?? []), ...pending],
    [thread, pending],
  );

  // No reset needed when the chat changes: the parent renders this with
  // `key={chat}`, so the whole component — pending bubbles included — is rebuilt.

  // The newest message is always at the bottom — open at the end.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, chat]);

  /**
   * Pulls the thread again, and the list with it.
   *
   * The returned promise settles once the thread has actually been refetched —
   * a sender waits on it before dropping its pending bubble, so the message
   * never blinks out between the two. `activity` is refreshed as well because
   * the list's key is built from it; without that a sent message would not
   * reach the list until the next socket event.
   */
  const refresh = async () => {
    const thread = queryClient.invalidateQueries({
      queryKey: ["chat-flow", "thread", chat],
    });
    void queryClient.invalidateQueries({ queryKey: ["chat-flow", "activity"] });
    void queryClient.invalidateQueries({ queryKey: ["chat-flow", "list"] });
    await thread;
  };

  const fail = (message: string) => toast.error(message);

  /**
   * What is being sent, captured before anything on screen changes.
   *
   * The composer is emptied in `onMutate`, which re-renders — and a re-render
   * hands React Query the newer `mutationFn`. Reading the draft from the
   * closure there meant sending the already-cleared value, and the server
   * rightly answered "Write a message or attach a file". So the text and the
   * file travel as the mutation's own variables.
   */
  const send = useMutation({
    mutationFn: async ({ text, file, replyTo }: SendVars) => {
      if (!chat) return;
      const formData = new FormData();
      if (file) {
        // Straight to S3; the message only carries the key.
        formData.set(
          "file_key",
          await uploadToS3(file, {
            category: "message",
            onProgress: (fraction) => {
              const id = sendingId.current;
              if (id) setUploads((all) => ({ ...all, [id]: fraction }));
            },
          }),
        );
      }

      const res = editing
        ? await editChatMessageAction(chat, editing.id, text)
        : await sendChatMessageAction(
            chat,
            text,
            file ? formData : undefined,
            replyTo?.id ?? null,
          );
      if (!res.ok) throw new Error(res.error);
    },
    /**
     * The composer empties and the bubble appears before the request goes out.
     *
     * An edit is left alone: there the text is already on screen, and swapping
     * it early would show the new wording even if the server refused it.
     */
    onMutate: ({ text, file, replyTo }: SendVars) => {
      if (editing) return { localId: null };
      if (!text && !file) return { localId: null };

      pendingSeq.current += 1;
      const localId = `${PENDING_PREFIX}${pendingSeq.current}`;
      /* The upload starts inside `mutationFn`, which does not know the bubble's
         id — this is how the two find each other. */
      sendingId.current = localId;
      setPending((list) => [
        ...list,
        {
          id: localId,
          sender_id: user?.id ?? null,
          sender_name: user?.name ?? null,
          sender_image_url: null,
          message: text || null,
          /*
           * The picture, while it is still going up.
           *
           * A photo sent without a caption made an empty bubble — no words, no
           * image, just a clock — for the whole upload, and once the real
           * message landed it sat beside it looking like a second thing sent by
           * mistake. The file is already in the browser, so it is shown from
           * there until the server's copy takes over.
           */
          file_url: file
            ? `${URL.createObjectURL(file)}#${encodeURIComponent(file.name)}`
            : null,
          created_at: new Date().toISOString(),
          is_mine: true,
          edited_at: null,
          deleted_at: null,
          reactions: {},
          can_edit: false,
          status: null,
          // The quote is shown straight away, built from what is already on
          // screen; the server's own copy replaces it a moment later.
          reply_to: replyTo
            ? {
                message_id: replyTo.id,
                sender_id: replyTo.sender_id,
                sender_name: replyTo.sender_name,
                sender_image_url: null,
                text: replyTo.message,
                file_url: replyTo.file_url,
                file_type: null,
              }
            : null,
        },
      ]);
      // A file sent on its own leaves whatever is being typed where it is.
      if (text) setDraft("");
      setReplying(null);
      if (fileRef.current) fileRef.current.value = "";
      return { localId };
    },
    /**
     * The refetch is awaited before the pending bubble is dropped.
     *
     * `onSettled` runs after this resolves, so the server's copy is already on
     * screen when the bubble goes. Dropping it as soon as the request returned
     * left a gap — the message appeared, vanished, and came back once the
     * thread arrived.
     */
    onSuccess: async () => {
      setDraft("");
      setEditing(null);
      setReplying(null);
      if (fileRef.current) fileRef.current.value = "";
      await refresh();
    },
    onError: (e: Error) => fail(e.message),
    /**
     * The bubble goes either way.
     *
     * On success the server's copy has arrived in its place; on failure it must
     * not stay behind pretending the message was sent — the toast says why.
     */
    onSettled: (_data, _error, _vars, context) => {
      /* Cleared before anything else: an edit leaves no pending bubble and
         returns below, and the latch has to come off either way. */
      sendInFlight.current = false;
      const localId = context?.localId;
      if (!localId) return;
      setPending((list) => {
        // The browser holds the preview open until it is let go of by name.
        const going = list.find((m) => m.id === localId);
        if (going?.file_url?.startsWith("blob:"))
          URL.revokeObjectURL(going.file_url.split("#")[0] ?? going.file_url);
        return list.filter((m) => m.id !== localId);
      });
      setUploads(({ [localId]: _gone, ...rest }) => rest);
      if (sendingId.current === localId) sendingId.current = null;
    },
  });

  /**
   * Reads the composer once and hands both values to the mutation.
   *
   * Everything that can send — the button and the Enter key — goes through here
   * so the capture happens in exactly one place.
   */
  const submit = () => {
    /* `send.isPending` disables the button, but Enter never goes near the
       button — and the flag only reaches it on the next render anyway. Two
       quick presses sent the same draft twice, and with a file attached
       uploaded the same file twice. The ref is true the instant the first
       press is handled. */
    if (sendInFlight.current) return;
    const text = draft.trim();
    const file = fileRef.current?.files?.[0] ?? null;
    if (!text && !file) return;
    sendInFlight.current = true;
    send.mutate({ text, file, replyTo: replying });
  };

  /* A message is gone for everyone once it goes, so it is asked for first. */
  const [toDelete, setToDelete] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: async (id: string) => {
      if (!chat) return;
      const res = await deleteChatMessageAction(chat, id);
      if (!res.ok) throw new Error(res.error);
    },
    onSuccess: () => {
      setToDelete(null);
      void refresh();
    },
    onError: (e: Error) => fail(e.message),
  });

  /** The messages whose reaction is still with the server, by id. */
  const reactInFlight = useRef(new Set<string>());

  const react = useMutation({
    mutationFn: async ({ id, emoji }: { id: string; emoji: string }) => {
      if (!chat) return;
      /*
       * One reaction request per message at a time.
       *
       * An emoji toggles, and the chip does not move until the thread comes
       * back — which is exactly when the second tap arrives and takes the
       * reaction straight off again. The chips carry no `disabled` of their
       * own and are rebuilt on every refetch, so the guard is a ref keyed by
       * message, read here rather than at the click: a ref may not be touched
       * while rendering, and the two taps are separate events anyway.
       */
      if (reactInFlight.current.has(id)) return;
      reactInFlight.current.add(id);
      try {
        const res = await reactToChatMessageAction(chat, id, emoji);
        if (!res.ok) throw new Error(res.error);
      } finally {
        reactInFlight.current.delete(id);
      }
    },
    onSuccess: () => void refresh(),
    onError: (e: Error) => fail(e.message),
  });

  if (!chat) {
    return (
      <div
        className={cn(
          "flex h-full flex-col items-center justify-center gap-2 text-muted-foreground",
          className,
        )}
      >
        <MessagesSquare className="size-8" />
        <p className="text-sm">Pick a chat to start reading.</p>
      </div>
    );
  }

  const title = thread?.title ?? fallbackTitle ?? "Chat";
  const kind = chat.split(":")[0] ?? "";
  const look = KIND_LOOK[kind];
  const Icon = look?.Icon ?? Users;

  return (
    <div className={cn("flex h-full flex-col", className)}>
      <div className="flex items-center gap-3 border-b p-3">
        {(thread?.is_group ?? Boolean(look)) ? (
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
            <AvatarFallback>
              {title.trim().charAt(0).toUpperCase() || "?"}
            </AvatarFallback>
          </Avatar>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{title}</p>
          {/* Typing takes the subtitle's place — on two lines the header
              would jump every time, which is distracting to read. */}
          {typingNames.length > 0 ? (
            <p className="truncate text-xs text-primary">
              {typingNames.length === 1
                ? `${typingNames[0]} is typing…`
                : `${typingNames.length} people are typing…`}
            </p>
          ) : thread?.subtitle ? (
            <p className="truncate text-xs text-muted-foreground">
              {thread.subtitle}
            </p>
          ) : null}
        </div>
      </div>

      {/* All of one child's chats — "All" plus each private parent. The
          strip only appears when the child has more than one parent. */}
      {thread && thread.tabs.length > 0 ? (
        <div className="flex gap-1.5 overflow-x-auto border-b px-3 py-2">
          {thread.tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => onOpenChat(tab.key)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors",
                tab.key === chat
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:bg-muted/70",
              )}
              aria-pressed={tab.key === chat}
            >
              {tab.label}
              {/* A marker on the open tab is pointless — it is being read. */}
              {tab.key !== chat && tab.unread > 0 ? (
                <span className="size-2 animate-pulse rounded-full bg-primary" />
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex-1 space-y-2 overflow-y-auto p-4">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading messages…
          </div>
        ) : messages.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            {data && !data.ok ? data.error : "No messages yet."}
          </p>
        ) : (
          messages.map((m, i) => {
            const previous = i > 0 ? messages[i - 1] : null;
            const showDay =
              dayLabel(m.created_at ?? null) !==
              dayLabel(previous?.created_at ?? null);
            const mine = m.is_mine;
            const deleted = Boolean(m.deleted_at);
            // Still on its way to the server: no real id yet, so nothing can act
            // on it and its tick is a clock rather than a delivery mark.
            const sending = m.id.startsWith(PENDING_PREFIX);
            const reactions = Object.entries(m.reactions).filter(
              ([, ids]) => ids.length > 0,
            );
            // Your own reaction — tapping it again removes it, so it has to look
            // different.
            const myReaction = user
              ? (reactions.find(([, ids]) => ids.includes(user.id))?.[0] ??
                null)
              : null;

            return (
              <div key={m.id}>
                {showDay ? (
                  <p className="my-3 text-center text-[12px] font-semibold text-muted-foreground">
                    {dayLabel(m.created_at ?? null)}
                  </p>
                ) : null}

                <div
                  className={cn(
                    "group relative flex flex-col",
                    mine ? "items-end" : "items-start",
                  )}
                >
                  <div
                    className={cn(
                      "max-w-[75%] rounded-card px-3.5 py-2 text-sm",
                      deleted
                        ? "bg-muted text-muted-foreground italic"
                        : mine
                          ? "rounded-br-sm bg-primary text-primary-foreground"
                          : "rounded-bl-sm bg-muted",
                    )}
                  >
                    {thread?.is_group && !mine && m.sender_name && !deleted ? (
                      <p className="mb-1 text-[12px] font-semibold text-indigo-500">
                        {m.sender_name}
                      </p>
                    ) : null}

                    {/* What this message answers. A stored copy, so it keeps
                        reading the way it did when the reply was written. */}
                    {m.reply_to && !deleted ? (
                      <div
                        className={cn(
                          "mb-1.5 rounded-md border-l-2 px-2 py-1 text-[12px]",
                          mine
                            ? "border-primary-foreground/60 bg-black/10"
                            : "border-primary bg-background/70",
                        )}
                      >
                        <p className="font-semibold">
                          {m.reply_to.sender_id === user?.id
                            ? "You"
                            : (m.reply_to.sender_name ?? "Unknown")}
                        </p>
                        <p className="line-clamp-2 opacity-80">
                          {quotePreview(m.reply_to)}
                        </p>
                      </div>
                    ) : null}

                    {m.file_url && !deleted ? (
                      <MessageAttachment
                        url={m.file_url}
                        progress={uploads[m.id] ?? null}
                      />
                    ) : null}

                    {m.message ? (
                      <p className="whitespace-pre-wrap">{m.message}</p>
                    ) : null}

                    <span
                      className={cn(
                        "mt-1 flex items-center justify-end gap-1 text-[12px]",
                        mine && !deleted
                          ? "text-primary-foreground"
                          : "text-muted-foreground",
                      )}
                    >
                      {m.edited_at && !deleted ? <span>edited</span> : null}
                      {clockTime(m.created_at ?? null)}
                      {mine && !deleted ? (
                        sending ? (
                          <Clock className="size-3" />
                        ) : (
                          <StatusTick status={m.status} />
                        )
                      ) : null}
                    </span>
                  </div>

                  {/* The existing reactions sit below too, so they must not
                      collide with the picker — they are nudged down a little. */}
                  {reactions.length > 0 ? (
                    <div className="mt-1 flex gap-1">
                      {reactions.map(([emoji, ids]) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => react.mutate({ id: m.id, emoji })}
                          className={cn(
                            "rounded-full border px-1.5 py-0.5 text-[12px] shadow-sm",
                            emoji === myReaction
                              ? "border-primary bg-primary/10"
                              : "bg-background",
                          )}
                          aria-label={`${ids.length} reacted with ${emoji}`}
                          aria-pressed={emoji === myReaction}
                        >
                          {emoji}
                          {ids.length > 1 ? (
                            <span className="ml-1 font-semibold text-muted-foreground">
                              {ids.length}
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {/* On hover only, floating below the bubble. `absolute`
                      so it takes no space: this row used to hold its place
                      always, leaving an empty strip under every message. Now it
                      neither shows nor shifts anything. */}
                  {!deleted && !sending ? (
                    <div
                      className={cn(
                        "pointer-events-none absolute -bottom-3 z-10 flex items-center gap-0.5 rounded-full border bg-background px-1.5 py-0.5 opacity-0 shadow-sm transition-opacity",
                        "group-hover:pointer-events-auto group-hover:opacity-100",
                        // Replying, reacting and editing are all writing.
                        !canWrite && "hidden",
                        // Your own messages sit on the right, so the actions go
                        // left — otherwise they would fall off the edge.
                        mine ? "right-2" : "left-2",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setReplying(m);
                          setEditing(null);
                        }}
                        className="rounded p-1 text-muted-foreground hover:text-foreground"
                        aria-label="Reply to message"
                      >
                        <CornerUpLeft className="size-3.5" />
                      </button>

                      {QUICK_REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => react.mutate({ id: m.id, emoji })}
                          className={cn(
                            "rounded px-0.5 text-sm leading-none",
                            emoji === myReaction
                              ? "bg-primary/15"
                              : "hover:bg-muted",
                          )}
                          aria-label={`React with ${emoji}`}
                          aria-pressed={emoji === myReaction}
                        >
                          {emoji}
                        </button>
                      ))}
                      {m.can_edit ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(m);
                            setDraft(m.message ?? "");
                          }}
                          className="rounded p-1 text-muted-foreground hover:text-foreground"
                          aria-label="Edit message"
                        >
                          <Pencil className="size-3.5" />
                        </button>
                      ) : null}
                      {mine && canDelete ? (
                        <button
                          type="button"
                          onClick={() => setToDelete(m.id)}
                          className="rounded p-1 text-muted-foreground hover:text-destructive"
                          aria-label="Delete message"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {canWrite ? (
        <div className="border-t p-3">
          {replying ? (
            <div className="mb-2 flex items-center gap-2 rounded-md border-l-2 border-primary bg-muted px-3 py-2 text-xs">
              <CornerUpLeft className="size-3.5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">
                  Replying to{" "}
                  {replying.sender_id === user?.id
                    ? "yourself"
                    : (replying.sender_name ?? "Unknown")}
                </span>
                <span className="block truncate opacity-80">
                  {quotePreview({
                    message_id: replying.id,
                    sender_id: replying.sender_id,
                    sender_name: replying.sender_name,
                    sender_image_url: null,
                    text: replying.message,
                    file_url: replying.file_url,
                    file_type: null,
                  })}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setReplying(null)}
                aria-label="Cancel reply"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : null}

          {editing ? (
            <div className="mb-2 flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-xs">
              <Pencil className="size-3.5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate">
                Editing: {editing.message ?? "Attachment"}
              </span>
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setDraft("");
                }}
                aria-label="Cancel editing"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : null}

          <div className="flex items-end gap-2">
            {/* The server does not support changing a file during an edit —
              hiding the button beats showing one that lies. */}
            {editing ? null : (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  accept={UPLOAD_ACCEPT}
                  className="hidden"
                  id="chat-flow-file"
                  aria-label="Attach a file"
                  onChange={(e) => {
                    /*
                     * Picked is sent, as the app does it.
                     *
                     * The file used to wait, unseen, for the next press of Send —
                     * nothing on screen said a file was attached, so it looked as
                     * if picking had done nothing. In a chat, choosing a file
                     * means "send this": it goes now, and its bubble shows it
                     * going up.
                     */
                    const file = e.target.files?.[0] ?? null;
                    if (!file || sendInFlight.current) return;
                    sendInFlight.current = true;
                    send.mutate({ text: "", file, replyTo: null });
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => fileRef.current?.click()}
                  aria-label="Attach a file"
                >
                  <Paperclip className="size-4" />
                </Button>
              </>
            )}

            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={editing ? "Edit your message" : "Type your message"}
              rows={1}
              className="max-h-32 min-h-10 resize-none"
              onKeyUp={signalTyping}
              onKeyDown={(e) => {
                // Enter sends, Shift+Enter makes a new line — what every chat app
                // does.
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
            />

            <Button
              type="button"
              size="icon"
              onClick={submit}
              disabled={send.isPending || (!draft.trim() && Boolean(editing))}
              aria-label={editing ? "Save changes" : "Send"}
            >
              {send.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
            </Button>
          </div>
        </div>
      ) : (
        <p className="border-t px-4 py-3 text-center text-xs text-muted-foreground">
          Your role can read this chat but not send messages.
        </p>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => {
          if (!open) setToDelete(null);
        }}
        title="Delete this message?"
        description="It disappears for everyone in the conversation; they will see that a message was deleted."
        confirmLabel="Delete"
        destructive
        loading={remove.isPending}
        onConfirm={() => {
          if (toDelete) remove.mutate(toDelete);
        }}
      />
    </div>
  );
}
