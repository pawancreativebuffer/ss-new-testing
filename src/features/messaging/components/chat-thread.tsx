"use client";

/**
 * Reusable Firestore-backed chat thread (Phase 7b/7c) — used by staff groups and per-kid group
 * conversations. Polls every ~6s for near-real-time delivery. When Firebase is not configured the
 * thread is simply empty (messages live in Firestore). Membership/metadata is managed elsewhere.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Paperclip, Send } from "lucide-react";
import { toast } from "sonner";

import { formatDateTime } from "@/lib/format";
import { isImageFile, isVideoFile } from "@/lib/media";
import { uploadToS3 } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useOnce } from "@/shared/ui";
import { LoadingImage } from "@/shared/ui/loading-image";
import { UPLOAD_ACCEPT } from "@/shared/upload-limits";

import {
  listChatAction,
  markChatSeenAction,
  sendChatAction,
} from "../chat-actions";
import { socketTokenAction } from "../chat-flow.actions";
import type { ChatKind } from "../services/chat.service";
import { useChatSocket } from "../use-chat-socket";

/**
 * What was sent, shown as what it is.
 *
 * Every attachment here used to be the same small link reading "Attachment", so
 * a photograph sent from the phone — where it is drawn in the bubble — arrived
 * on this side as a web address with a paperclip in front of it. The reader had
 * to click to find out whether a picture had even been sent. A picture is a
 * picture now and a video plays; anything else stays a named link, which is all
 * a spreadsheet can usefully be.
 *
 * The kind is read from the url because that is all there is: the stored
 * message carries the file's address and nothing about its type.
 */
function ChatAttachment({ url }: { url: string }) {
  const name = attachmentName(url);

  if (isImageFile(url)) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-1 block w-fit"
      >
        <LoadingImage
          src={url}
          alt={name}
          fit="natural"
          className="max-h-64 max-w-[16rem] overflow-hidden rounded-card-sm"
          imageClassName="object-contain"
        />
      </a>
    );
  }

  if (isVideoFile(url)) {
    return (
      <video
        src={url}
        controls
        className="mt-1 max-h-64 max-w-[16rem] rounded-card-sm bg-black object-contain"
      />
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-1 inline-flex items-center gap-1 text-xs underline"
    >
      <Paperclip className="size-3" /> {name}
    </a>
  );
}

/** The file's own name, off the end of its url — the server sends no filename. */
function attachmentName(url: string): string {
  const last = url.split("?")[0]?.split("/").pop() ?? "";
  try {
    return decodeURIComponent(last) || "Attachment";
  } catch {
    // A badly encoded name is still a name; show it as it stands.
    return last || "Attachment";
  }
}

export function ChatThread({
  kind,
  docId,
  receiverId,
  className,
}: {
  kind: ChatKind;
  docId: string | null;
  /** The other 1:1 participant (staff/admin) — mirrors the message to MySQL for the mobile API. */
  receiverId?: number;
  className?: string;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const bottomRef = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const enabled = Boolean(docId);
  /**
   * Messages arrive over the socket — no timer.
   *
   * This used to poll every 6 seconds, reading the thread's Firestore documents
   * each time. The page is off the menu now but its route is still live, and if
   * someone opened it that one poll could eat the Firestore quota on its own —
   * roughly 500 reads a minute, almost all of them to hear "nothing new".
   */
  const { data: messages = [] } = useQuery({
    queryKey: ["chat", kind, docId],
    queryFn: () => listChatAction(kind, docId!),
    enabled,
  });

  // The same key the chat flow uses, so both surfaces share one token and one
  // connection — and it stays outside the `chat-flow` prefix that gets
  // invalidated wholesale on reconnect.
  const { data: tokenResult } = useQuery({
    queryKey: ["chat-socket-token"],
    queryFn: socketTokenAction,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  useChatSocket(
    tokenResult?.ok ? tokenResult.data.token : null,
    (event) => {
      // Only this chat's event — the document id is the same on both sides.
      if (event.doc_id !== docId) return;
      void queryClient.invalidateQueries({ queryKey: ["chat", kind, docId] });
      void queryClient.invalidateQueries({ queryKey: ["messages"] });
    },
    // Messages sent while the socket was down were missed.
    () => {
      void queryClient.invalidateQueries({ queryKey: ["chat", kind, docId] });
    },
  );

  // Opening a chat marks it read for me (legacy seen-on-open); refresh the contact list badges.
  useEffect(() => {
    if (!docId) return;
    void markChatSeenAction(kind, docId).then(() =>
      queryClient.invalidateQueries({ queryKey: ["messages"] }),
    );
  }, [kind, docId, queryClient]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  /**
   * Sends what is typed, or — handed one — a picked file on its own.
   *
   * A file goes the moment it is picked, as it does in the app. It used to wait
   * unseen for the next press of Send, with nothing on screen to say a file was
   * attached, so picking one looked as if it had done nothing.
   */
  const send = async (picked?: File) => {
    const file = picked ?? null;
    const text = picked ? "" : message.trim();
    if (!docId || (!text && !file)) return;
    setSending(true);
    try {
      const fd = new FormData();
      fd.set("kind", kind);
      fd.set("docId", docId);
      if (receiverId) fd.set("receiverId", String(receiverId));
      if (text) fd.set("message", text);
      if (file) {
        fd.set("file_key", await uploadToS3(file, { category: "message" }));
      }
      const res = await sendChatAction(fd);
      if (res.ok) {
        if (!file) setMessage("");
        await queryClient.invalidateQueries({
          queryKey: ["chat", kind, docId],
        });
        // Refresh contact-list previews/badges (new last message).
        await queryClient.invalidateQueries({ queryKey: ["messages"] });
      } else {
        toast.error(res.error);
      }
    } catch (error) {
      /* A refused upload — too large, or a kind we do not take. It threw
         from `uploadToS3` and used to go nowhere at all, leaving the composer
         to look as though nothing had happened. */
      toast.error(
        error instanceof Error ? error.message : "That file could not be sent.",
      );
    } finally {
      setSending(false);
      // Cleared either way, so the same file can be picked again after a failure.
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  /* `sending` disables the button, but Enter sends without going near it — two
     quick presses sent the message twice and uploaded the same file twice. The
     latch is held for as long as `send` is actually running, which is what the
     flag only looks like it is doing. */
  const [sendOnce] = useOnce(send);

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {!docId ? (
          <p className="text-center text-sm text-muted-foreground">
            No conversation selected.
          </p>
        ) : messages.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground">
            No messages yet.
          </p>
        ) : (
          messages.map((m) => {
            const mine = m.sender_id === user?.id;
            return (
              <div
                key={m.id}
                className={cn(
                  "flex flex-col",
                  mine ? "items-end" : "items-start",
                )}
              >
                {!mine && m.sender_name ? (
                  <span className="mb-0.5 text-[12px] font-medium text-muted-foreground">
                    {m.sender_name}
                  </span>
                ) : null}
                <div
                  className={cn(
                    "max-w-[75%] rounded-card px-3 py-2 text-sm",
                    mine
                      ? "rounded-br-sm bg-primary text-primary-foreground"
                      : "rounded-bl-sm bg-muted",
                  )}
                >
                  {m.message ? (
                    <p className="whitespace-pre-wrap">{m.message}</p>
                  ) : null}
                  {m.file_url ? <ChatAttachment url={m.file_url} /> : null}
                </div>
                <span className="mt-0.5 text-[12px] text-muted-foreground">
                  {m.created_at ? formatDateTime(m.created_at) : ""}
                </span>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <div className="flex items-end gap-2 border-t p-3">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-9 shrink-0"
          title="Attach a file"
          onClick={() => fileRef.current?.click()}
          disabled={!docId}
        >
          <Paperclip className="size-4" />
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept={UPLOAD_ACCEPT}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) sendOnce(file);
          }}
        />
        <Textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              sendOnce();
            }
          }}
          placeholder="Type a message…"
          rows={1}
          disabled={!docId}
          className="max-h-32 min-h-9 resize-none"
        />
        <Button
          type="button"
          size="icon"
          className="size-9 shrink-0"
          onClick={() => sendOnce()}
          disabled={sending || !docId}
          title="Send"
        >
          {sending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Send className="size-4" />
          )}
        </Button>
      </div>
    </div>
  );
}
