"use client";

/**
 * The chat's realtime connection.
 *
 * Before this, the list and the thread both ran on timers. That poll mostly came
 * back with "nothing new" and read ~108 Firestore documents to say it — a single
 * user with one open screen ate Firestore's whole daily quota in an hour. Now the
 * server says when something changed, and only then is anything fetched.
 *
 * The client never claims to be a member of a chat. It connects with its own
 * token; the server reads the document itself to see who the members are and
 * sends only to them.
 */
import { useCallback, useEffect, useRef } from "react";
import { io, type Socket } from "socket.io-client";

export interface ChatChangedEvent {
  collection: string;
  doc_id: string;
  message_count: number;
  last_activity: string | null;
  /** Who wrote the last message; absent from a server older than the field. */
  sender_id?: number | null;
  sender_name?: string | null;
}

export interface ChatTypingEvent {
  collection: string;
  doc_id: string;
  user_id: number;
  name: string | null;
  is_typing: boolean;
}

/**
 * One connection for the whole page, shared by everyone who asks for it.
 *
 * `io(url)` does not give each caller a socket of its own: socket.io multiplexes
 * on the URL and namespace, so two components calling it get **the same object**.
 * Each used to close that object on unmount — so closing a thread closed the
 * connection the still-mounted chat list was using, and nothing reconnected it
 * (the list's effect never re-ran, its token had not changed). From then on the
 * page was silent: no new-message dot, no live message, no typing indicator,
 * with nothing on screen to say the connection had gone.
 *
 * So the connection is owned here, counted, and closed only when the last
 * component using it has gone.
 */
interface Subscriber {
  change: (event: ChatChangedEvent) => void;
  reconnect?: () => void;
  typing?: (event: ChatTypingEvent) => void;
}

const subscribers = new Set<{ current: Subscriber }>();
let shared: Socket | null = null;
let sharedToken: string | null = null;
let hadConnected = false;

function forEachSubscriber(run: (s: Subscriber) => void) {
  // A copy, because a subscriber may unsubscribe while the set is being walked.
  for (const entry of [...subscribers]) run(entry.current);
}

function openShared(token: string): Socket {
  const url = process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:4001";
  const socket: Socket = io(url, {
    auth: { token },
    // WebSocket is sometimes blocked by a corporate proxy or a mobile network;
    // falling back to polling keeps the connection alive.
    transports: ["websocket", "polling"],
    // Never hand back a socket another part of the page is already using — that
    // is the sharing this module exists to control.
    forceNew: true,
  });

  socket.on("connect", () => {
    // Not the first connect — the screen is already fresh. Only on reconnect.
    if (hadConnected) forEachSubscriber((s) => s.reconnect?.());
    hadConnected = true;
  });
  socket.on("chat:changed", (event: ChatChangedEvent) =>
    forEachSubscriber((s) => s.change(event)),
  );
  socket.on("chat:typing", (event: ChatTypingEvent) =>
    forEachSubscriber((s) => s.typing?.(event)),
  );

  return socket;
}

function closeShared() {
  shared?.close();
  shared = null;
  sharedToken = null;
  hadConnected = false;
}

/**
 * If the socket drops, the messages sent in the meantime are missed.
 *
 * So everything is refreshed once on reconnect — simpler and more reliable than
 * trying to work out how long the connection was down.
 */
export function useChatSocket(
  token: string | null,
  onChange: (event: ChatChangedEvent) => void,
  onReconnect?: () => void,
  onTyping?: (event: ChatTypingEvent) => void,
) {
  /**
   * The callbacks are kept in a ref.
   *
   * Otherwise every render would create new functions and the socket would keep
   * dropping and reconnecting — worse than the poll, since every reconnect is a
   * fresh handshake.
   */
  const subscriberRef = useRef<Subscriber>({
    change: onChange,
    reconnect: onReconnect,
    typing: onTyping,
  });

  // Writing a ref during render is wrong for React (concurrent rendering can run
  // it twice) — so it is written in an effect.
  useEffect(() => {
    subscriberRef.current = {
      change: onChange,
      reconnect: onReconnect,
      typing: onTyping,
    };
  }, [onChange, onReconnect, onTyping]);

  useEffect(() => {
    if (!token) return;

    // Signing in as someone else must not keep the previous person's socket:
    // the server decides what to send from the token it was handed.
    if (shared && sharedToken !== token) closeShared();
    if (!shared) {
      sharedToken = token;
      shared = openShared(token);
    }

    const entry = subscriberRef;
    subscribers.add(entry);
    return () => {
      subscribers.delete(entry);
      // The last component out turns off the light — while anyone is still
      // listening, the connection stays exactly as it was.
      if (subscribers.size === 0) closeShared();
    };
  }, [token]);

  /**
   * Sending "I am typing".
   *
   * Deliberately not throttled here — the throttle belongs to the caller, which
   * knows when the user stopped. This is only the channel.
   */
  return useCallback((collection: string, docId: string, isTyping: boolean) => {
    shared?.emit("typing", {
      collection,
      doc_id: docId,
      is_typing: isTyping,
    });
  }, []);
}
