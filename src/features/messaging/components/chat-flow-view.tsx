"use client";

/**
 * Messages — one screen, two halves.
 *
 * Every chat on the left (search + the role's chips), the open chat on the
 * right. There used to be three separate tables here (Staff / Group / Admin)
 * with each chat opening in a dialog — which never showed what was going on
 * where, and moving from one chat to another meant closing the dialog and
 * searching again.
 *
 * The data comes from the same services the mobile app uses, so both surfaces
 * get one answer: which chats a role gets, who may talk to whom, and what the
 * ticks mean.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Megaphone, Paperclip, Search, Users } from "lucide-react";
import { toast } from "sonner";

import { ROLE } from "@/config/constants";
import { uploadToS3 } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useOnce } from "@/shared/ui";
import { handleCloseRequest } from "@/shared/ui/dismiss-guard";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";
import { UPLOAD_ACCEPT } from "@/shared/upload-limits";

import {
  broadcastToStaffAction,
  broadcastToStudentsAction,
  socketTokenAction,
  startableChatsAction,
} from "../chat-flow.actions";
import { useChatSocket } from "../use-chat-socket";
import { ChatListPanel } from "./chat-list-panel";
import { ChatThreadPanel } from "./chat-thread-panel";

/** Which side a broadcast is aimed at — students, or teachers and admins. */
type BroadcastAudience = "students" | "staff";

interface OpenChat {
  id: string;
  title: string;
}

/**
 * The cached shape of a thread query — the fields this file reads from it.
 *
 * `tabs` is here because a socket event for a sibling tab has to be able to
 * light that tab's dot without refetching anything.
 */
type ThreadQueryData =
  | {
      ok: true;
      data: {
        doc_id: string | null;
        tabs: {
          key: string;
          label: string;
          unread: number;
          doc_id: string | null;
        }[];
      };
    }
  | { ok: false; error: string }
  | undefined;

export function ChatFlowView() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState<OpenChat | null>(null);
  const [isPicking, setIsPicking] = useState(false);
  /**
   * Which broadcast is open, or `null` for none.
   *
   * Two entry points rather than one dialog that asks: the sender already knows
   * whether they are telling the school or the staff, and one chip fewer is one
   * decision fewer.
   */
  const [broadcasting, setBroadcasting] = useState<BroadcastAudience | null>(
    null,
  );

  const isAdmin = user?.role === ROLE.SCHOOL_ADMIN;
  /* A written role broadcasts to its children's chats with Write on Messages,
     as a teacher does, and into office chats with Admin; the staff broadcast
     stays the office's. */
  const canBroadcast =
    useCan("messages", "write") ?? (isAdmin || user?.role === ROLE.TEACHER);
  const canUseOffice = useCan("messages", "admin") ?? isAdmin;
  const canStartChat = useCan("messages", "write") ?? true;

  /**
   * The socket's token — fetched once and kept for the session.
   *
   * `staleTime: Infinity` because every refetch mints a new token, and a new
   * token string tears the socket down and builds another one.
   *
   * Its key deliberately sits OUTSIDE the `chat-flow` prefix. Losing the
   * connection invalidates that whole prefix to catch up on what was missed,
   * and while the token lived under it that invalidation refetched the token
   * too — a new token closed the socket, socket.io reconnected, the reconnect
   * invalidated everything again, and the client spent its life connecting and
   * disconnecting. Events arriving mid-churn were simply lost, which is why the
   * web missed live updates that the app received.
   */
  const { data: tokenResult } = useQuery({
    queryKey: ["chat-socket-token"],
    queryFn: socketTokenAction,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const socketToken = tokenResult?.ok ? tokenResult.data.token : null;

  /**
   * Fetch only when the server says something changed. No timer.
   *
   * The thread is matched by document id, not by ref: the same chat's ref
   * differs per recipient (one calls it `admin:324`, another `admin:2`), while
   * the document id is the same for everyone.
   */
  /**
   * Who is typing right now, per chat.
   *
   * This is not stored anywhere, it only lives on screen. Each name carries a
   * timer that removes it after 5 seconds: if the sender's app closes or their
   * network drops, "typing" must not stay stuck forever.
   */
  const [typingBy, setTypingBy] = useState<
    Record<string, Record<number, string>>
  >({});
  const typingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>(
    {},
  );

  useEffect(
    () => () => {
      for (const t of Object.values(typingTimers.current)) clearTimeout(t);
    },
    [],
  );

  const emitTyping = useChatSocket(
    socketToken,
    (event) => {
      void queryClient.invalidateQueries({ queryKey: ["chat-flow", "list"] });
      void queryClient.invalidateQueries({
        queryKey: ["chat-flow", "thread"],
        predicate: (q) => {
          const result = q.state.data as ThreadQueryData;
          if (!result || !result.ok) return false;
          /**
           * A `null` doc id means that chat's Firestore document did not exist
           * yet when we read it.
           *
           * The document is created with the first message, and its id will
           * never match our `null` — so such an open chat would sit there
           * silently empty. This is exactly the case where someone starts a
           * conversation with you for the first time.
           */
          if (result.data.doc_id === null) return true;
          return result.data.doc_id === event.doc_id;
        },
      });

      /**
       * The message may belong to a sibling tab of the open chat.
       *
       * Those tabs are a different chat, so the invalidation above skips them and
       * the strip stayed unchanged until the chat was closed and reopened. Only a
       * dot is shown there, never a number, so the count is bumped in place —
       * no request, and opening that tab replaces it with the server's own.
       */
      queryClient.setQueriesData<ThreadQueryData>(
        { queryKey: ["chat-flow", "thread"] },
        (result) => {
          if (!result?.ok) return result;
          if (result.data.doc_id === event.doc_id) return result;
          if (!result.data.tabs.some((t) => t.doc_id === event.doc_id)) {
            return result;
          }
          return {
            ...result,
            data: {
              ...result.data,
              tabs: result.data.tabs.map((t) =>
                t.doc_id === event.doc_id
                  ? { ...t, unread: Math.max(t.unread, 1) }
                  : t,
              ),
            },
          };
        },
      );

      /**
       * A tab whose chat does not exist yet cannot be recognised by its id.
       *
       * A parent's private thread is created by its first message, so until then
       * the tab carries `doc_id: null` — and that first message, the one most
       * worth a dot, announces an id the strip has never seen and matches
       * nothing above. The dot stayed dark until the chat was closed and
       * reopened, which is when nobody is looking.
       *
       * So when the id matched no tab and a tab here is still waiting for its
       * first message, ask the server: it knows which chat that id belongs to.
       * Only that case refetches — an event for an unrelated chat still costs
       * nothing.
       */
      void queryClient.invalidateQueries({
        predicate: (query) => {
          if (query.queryKey[0] !== "chat-flow") return false;
          if (query.queryKey[1] !== "thread") return false;
          const result = query.state.data as ThreadQueryData | undefined;
          if (!result?.ok) return false;
          if (result.data.doc_id === event.doc_id) return false;
          if (result.data.tabs.some((t) => t.doc_id === event.doc_id)) {
            return false;
          }
          return result.data.tabs.some((t) => t.doc_id === null);
        },
      });
    },
    // Messages sent while the socket was down are missed — so everything is
    // refreshed once on reconnect.
    () => {
      void queryClient.invalidateQueries({ queryKey: ["chat-flow"] });
    },
    (event) => {
      const key = `${event.doc_id}:${event.user_id}`;
      clearTimeout(typingTimers.current[key]);

      setTypingBy((prev) => {
        const forChat = { ...(prev[event.doc_id] ?? {}) };
        if (event.is_typing) {
          forChat[event.user_id] = event.name ?? "Someone";
        } else {
          delete forChat[event.user_id];
        }
        return { ...prev, [event.doc_id]: forChat };
      });

      if (event.is_typing) {
        typingTimers.current[key] = setTimeout(() => {
          setTypingBy((prev) => {
            const forChat = { ...(prev[event.doc_id] ?? {}) };
            delete forChat[event.user_id];
            return { ...prev, [event.doc_id]: forChat };
          });
        }, 5000);
      }
    },
  );

  return (
    /* Two columns only once there is room for two.
       At `md:` (768px) the 256px sidebar is still pinned open, which left the
       thread pane about 152px wide inside a box that clips its overflow —
       Messages was unusable on a portrait iPad. And `minmax(0, …)` on both
       tracks, so a long message or a long name cannot push either one wider
       than the box. */
    <div className="grid h-[calc(100svh-10.25rem)] min-h-[32rem] grid-cols-1 overflow-hidden rounded-lg border border-border bg-card shadow-card lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
      <div className="flex min-h-0 flex-col border-r">
        <ChatListPanel
          activeChat={open?.id ?? null}
          onSelect={(chat) => setOpen({ id: chat.id, title: chat.title })}
          onNewMessage={canStartChat ? () => setIsPicking(true) : undefined}
          className="min-h-0 flex-1"
        />
        {/* Both admins and teachers can broadcast to students; the server keeps
            a teacher to their own rooms. Only admins reach the staff. */}
        {canBroadcast ? (
          <div className="flex flex-col gap-2 border-t p-3">
            <Button
              variant="outline"
              className="w-full"
              onClick={() => setBroadcasting("students")}
            >
              <Megaphone className="mr-2 size-4" />
              Broadcast to students
            </Button>
            {isAdmin ? (
              <Button
                variant="outline"
                className="w-full"
                onClick={() => setBroadcasting("staff")}
              >
                <Megaphone className="mr-2 size-4" />
                Broadcast to staff
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <ChatThreadPanel
        // A new panel per chat — the draft and any edit are dropped automatically.
        key={open?.id ?? "none"}
        chat={open?.id ?? null}
        typingBy={typingBy}
        onTyping={emitTyping}
        fallbackTitle={open?.title}
        onOpenChat={(id) => setOpen({ id, title: open?.title ?? "" })}
        className="min-h-0"
      />

      <NewChatDialog
        open={isPicking}
        onOpenChange={setIsPicking}
        onPick={(id, title) => {
          setOpen({ id, title });
          setIsPicking(false);
        }}
      />

      <BroadcastDialog
        open={broadcasting !== null}
        onOpenChange={(next) => setBroadcasting(next ? broadcasting : null)}
        audience={broadcasting ?? "students"}
        canUseOffice={canUseOffice}
        onSent={() => {
          setBroadcasting(null);
          void queryClient.invalidateQueries({
            queryKey: ["chat-flow", "list"],
          });
        }}
      />
    </div>
  );
}

/** For starting a new chat — including people never messaged before. */
function NewChatDialog({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (id: string, title: string) => void;
}) {
  const [search, setSearch] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["chat-flow", "startable"],
    queryFn: startableChatsAction,
    enabled: open,
  });

  const contacts = data?.ok ? data.data.contacts : [];
  const query = search.trim().toLowerCase();
  const visible = query
    ? contacts.filter(
        (c) =>
          c.name.toLowerCase().includes(query) ||
          c.role_label.toLowerCase().includes(query),
      )
    : contacts;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New message</DialogTitle>
          <DialogDescription>
            Pick a student, teacher or admin to start a conversation.
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search people or students"
            className="pl-9"
            aria-label="Search people or students"
          />
        </div>

        {/* The whole list, scrolled by the panel — a box of its own scrolled
            half of it while the panel sat still. */}
        <div>
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading…
            </div>
          ) : visible.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {data && !data.ok ? data.error : "No one to message."}
            </p>
          ) : (
            <ul className="divide-y">
              {visible.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onPick(c.id, c.name)}
                    className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-muted/40"
                  >
                    {c.is_group ? (
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-600">
                        <Users className="size-4" />
                      </span>
                    ) : (
                      <Avatar className="size-9 shrink-0">
                        <AvatarImage
                          src={c.image_url ?? undefined}
                          alt={c.name}
                        />
                        <AvatarFallback>
                          {c.name.trim().charAt(0).toUpperCase() || "?"}
                        </AvatarFallback>
                      </Avatar>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">
                        {c.name}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {c.role_label}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * One message into many chats at once — students or staff.
 *
 * Everyone gets it in their existing chat: no separate "broadcast" thread is
 * created, so a reply lands where the sender is already looking. A thread of its
 * own would drop replies somewhere the sender never opens.
 *
 * "Everyone" is the default because that is what a broadcast usually means — a
 * holiday notice, an event reminder. Picking individuals sits beside it rather
 * than in its place: making the sender choose names every time would turn the
 * most common task into the longest one.
 *
 * Who may actually receive it is the server's decision. A teacher reaches only
 * their own rooms' students, and no office groups at all, whatever this dialog
 * sends.
 */
function BroadcastDialog({
  open,
  onOpenChange,
  onSent,
  audience,
  canUseOffice,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSent: () => void;
  /** Which side this was opened for — the dialog does not ask again. */
  audience: BroadcastAudience;
  /** Office groups hold no teachers, so only admins may broadcast into them. */
  canUseOffice: boolean;
}) {
  const [message, setMessage] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [toEveryone, setToEveryone] = useState(true);
  const [chatType, setChatType] = useState<"school" | "office">("school");
  const [search, setSearch] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ["chat-flow", "startable"],
    queryFn: startableChatsAction,
    enabled: open,
  });

  const forStudents = audience === "students";

  /**
   * Each side picks from its own list.
   *
   * A staff broadcast puts teachers and admins together: to the sender that is
   * one task — "tell the staff" — and an admin is in every chat anyway.
   */
  const people = (data?.ok ? data.data.contacts : []).filter((c) =>
    forStudents
      ? c.id.startsWith("school:")
      : c.id.startsWith("staff:") || c.id.startsWith("admin:"),
  );

  const query = search.trim().toLowerCase();
  const visible = query
    ? people.filter((c) => c.name.toLowerCase().includes(query))
    : people;

  const reset = () => {
    setMessage("");
    setPicked([]);
    setToEveryone(true);
    setChatType("school");
    setSearch("");
    setFileName(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  /* A broadcast is one shot — a second press would put the same notice in
     every chat again, and there is no taking it back. */
  const [send, isSending] = useOnce(async () => {
    const file = fileRef.current?.files?.[0] ?? null;
    const targets = toEveryone ? people.map((c) => c.id) : picked;

    if (forStudents) {
      /**
       * The students endpoint wants kid ids, the staff one wants chat refs.
       *
       * A student row's id already carries the kid id (`school:164`), so the
       * number is taken from it rather than tracked separately.
       */
      const formData = new FormData();
      if (file) {
        // Straight to S3; the message only carries the key.
        formData.set(
          "file_key",
          await uploadToS3(file, { category: "message" }),
        );
      }
      const kidIds: number[] | "all" = toEveryone
        ? "all"
        : targets
            .map((ref) => Number(ref.split(":")[1]))
            .filter((n) => Number.isFinite(n) && n > 0);

      const res = await broadcastToStudentsAction(
        kidIds,
        chatType,
        message,
        file ? formData : undefined,
      );
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.data.sent === 1
          ? "Message sent to 1 chat."
          : `Message sent to ${res.data.sent} chats.`,
      );
    } else {
      const formData = new FormData();
      if (file) {
        // Straight to S3; the message only carries the key.
        formData.set(
          "file_key",
          await uploadToS3(file, { category: "message" }),
        );
      }
      const res = await broadcastToStaffAction(
        targets,
        message,
        file ? formData : undefined,
      );
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.data.sent === 1
          ? "Message sent to 1 chat."
          : `Message sent to ${res.data.sent} chats.`,
      );
    }

    reset();
    onSent();
  });

  const canSend =
    (message.trim().length > 0 || fileName !== null) &&
    (toEveryone || picked.length > 0);

  return (
    <Dialog
      open={open}
      /* Closing clears the draft — reopening must not show a half-written
         message, or an old one could go out by mistake — so Escape and a
         mis-aimed click on the backdrop are refused while there is a message,
         a file or a chosen list of recipients to lose. */
      onOpenChange={(next, details) =>
        handleCloseRequest(next, details, {
          close: () => {
            reset();
            onOpenChange(false);
          },
          hasUnsavedWork: Boolean(
            message.trim() || fileName || picked.length > 0,
          ),
          isBusy: isSending,
        })
      }
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {forStudents ? "Broadcast to students" : "Broadcast to staff"}
          </DialogTitle>
          <DialogDescription>
            One message lands in each chat, so replies come back to you.
          </DialogDescription>
        </DialogHeader>

        {/* School and Office are two different conversations with different
            members, so the sender has to say which one. Teachers are not in
            office groups, which is why only admins see this. */}
        {forStudents && canUseOffice ? (
          <div className="flex gap-1.5">
            {(
              [
                ["school", "Classroom"],
                ["office", "Office"],
              ] as ["school" | "office", string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setChatType(value)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-semibold",
                  chatType === value
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}

        <div className="flex gap-1.5">
          {(
            [
              [true, "Everyone"],
              [
                false,
                picked.length > 0 ? `Selected (${picked.length})` : "Choose",
              ],
            ] as [boolean, string][]
          ).map(([value, label]) => (
            <button
              key={label}
              type="button"
              onClick={() => setToEveryone(value)}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-semibold",
                toEveryone === value
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {!toEveryone ? (
          <>
            <div className="relative">
              <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={forStudents ? "Search students" : "Search staff"}
                className="pl-9"
                aria-label={forStudents ? "Search students" : "Search staff"}
              />
            </div>

            <ul className="max-h-52 divide-y overflow-y-auto rounded-md border">
              {visible.length === 0 ? (
                <li className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No one found.
                </li>
              ) : (
                visible.map((c) => {
                  const selected = picked.includes(c.id);
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() =>
                          setPicked((list) =>
                            selected
                              ? list.filter((x) => x !== c.id)
                              : [...list, c.id],
                          )
                        }
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/60"
                        aria-pressed={selected}
                      >
                        <span
                          className={cn(
                            "flex size-4 items-center justify-center rounded border",
                            selected && "border-primary bg-primary",
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {c.name}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {c.role_label}
                        </span>
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </>
        ) : null}

        <Textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Write your message"
          rows={4}
        />

        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept={UPLOAD_ACCEPT}
            className="hidden"
            id="broadcast-file"
            aria-label="Attach a file"
            onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)}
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
          {fileName ? (
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {fileName}
            </span>
          ) : null}
        </div>

        <Button onClick={send} disabled={isSending || !canSend}>
          {isSending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          {toEveryone
            ? "Send to everyone"
            : `Send to ${picked.length} ${picked.length === 1 ? "chat" : "chats"}`}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
