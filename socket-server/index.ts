/**
 * Realtime chat server.
 *
 * This runs outside Next, as its own process. Turning Next into a custom server
 * would change how a production-ready app boots, and a socket needs a
 * long-running process, which does not fit Next's request/response model.
 *
 * It does one thing: when Firestore changes, tell the people in that chat. That
 * removes polling entirely. Every client used to ask every 10-20 seconds, and
 * almost every answer was "nothing new" — enough to burn Firestore's daily quota
 * in about an hour.
 *
 * Cost is now independent of how many people are connected: one listener here
 * serves everyone, and a new message is a single read whether 5 or 50 are online.
 *
 *     Laravel portal ──┐
 *                      ├──> Firestore ──> this server ──> user:<id> rooms
 *     ss_new / app  ───┘
 *
 * The Laravel portal writes to Firestore directly too, so "emit after our own
 * write" would not have been enough — without the listener, a message sent from
 * the old portal never reaches the app live.
 */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { cert, initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  Timestamp,
  type DocumentData,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from "firebase-admin/firestore";
import { jwtVerify } from "jose";
import { Server, type Socket } from "socket.io";

import { currentRoster } from "../src/features/messaging/lib/group-roster";
import { PrismaClient } from "../src/generated/prisma/client";
import { startScheduler } from "./scheduler";

/* ------------------------------- config ---------------------------------- */

/**
 * Read `.env` ourselves.
 *
 * This process runs outside Next, so Next's env loading is not available. Same
 * file, same values — both must point at one Firebase project and share one
 * AUTH_SECRET, or tokens minted here would not verify in Next.
 */
function loadEnv(): Record<string, string> {
  const out: Record<string, string> = { ...process.env } as Record<
    string,
    string
  >;
  for (const file of [".env.local", ".env"]) {
    try {
      const raw = readFileSync(path.join(process.cwd(), file), "utf8");
      for (const line of raw.split("\n")) {
        const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
        // First file read wins, so `.env.local` overrides `.env`.
        if (m?.[1] && m[2] !== undefined && out[m[1]] === undefined) {
          out[m[1]] = m[2].replace(/^"|"$/g, "");
        }
      }
    } catch {
      // A missing file is fine — the value may come from the environment.
    }
  }
  return out;
}

const env = loadEnv();
const PORT = Number(env.SOCKET_PORT ?? 4001);

function required(name: string): string {
  const value = env[name];
  if (!value) {
    throw new Error(
      `${name} is missing. The socket server reads the same .env as the web app.`,
    );
  }
  return value;
}

const AUTH_SECRET = new TextEncoder().encode(required("AUTH_SECRET"));

const COLLECTIONS = {
  group: required("FIREBASE_GROUP_CHAT_COLLECTION"),
  conversation: required("FIREBASE_CONVERSATION_COLLECTION"),
  staffGroup: required("FIREBASE_STAFF_GROUP_CHAT_COLLECTION"),
  admin: required("FIREBASE_ADMIN_CHAT_COLLECTION"),
  staff: required("FIREBASE_STAFF_CHAT_COLLECTION"),
} as const;

/* ------------------------------ firestore -------------------------------- */

const db: Firestore = getFirestore(
  initializeApp({
    credential: cert({
      projectId: required("FIREBASE_PROJECT_ID"),
      clientEmail: required("FIREBASE_CLIENT_EMAIL"),
      privateKey: required("FIREBASE_PRIVATE_KEY").replace(/\\n/g, "\n"),
    }),
  }),
);

const sql = new PrismaClient({
  adapter: new PrismaMariaDb(required("DATABASE_URL")),
});

/* -------------------------------- helpers -------------------------------- */

function toNum(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() && !isNaN(Number(value))) {
    return Number(value);
  }
  return null;
}

/**
 * Who is in a chat, read from the document's own fields.
 *
 * `unreadMessages` keys are deliberately ignored. That map is a counter, not a
 * membership list; legacy data has ids in it that were never in the chat (one
 * document even has `"undefined"`). Treating those as members would send a
 * stranger events about other people's conversations.
 */
function participantsOf(data: DocumentData): number[] {
  const ids = new Set<number>();
  const add = (v: unknown) => {
    const n = toNum(v);
    if (n != null && n > 0) ids.add(n);
  };

  if (Array.isArray(data.user_ids)) data.user_ids.forEach(add);
  if (Array.isArray(data.members_ids)) data.members_ids.forEach(add);
  if (Array.isArray(data.users)) {
    (data.users as DocumentData[]).forEach((u) => add(u?.id));
  }
  if (Array.isArray(data.members)) {
    (data.members as DocumentData[]).forEach((m) =>
      add(m?.staff_id ?? m?.user_id ?? m?.id),
    );
  }
  return [...ids];
}

/**
 * Members of a kid group or a private conversation live in MySQL.
 *
 * Neither kind of Firestore document carries a participant list — they hold only
 * `last_message`, `message_count` and `unreadMessages`. Reading members from the
 * document returned an empty list, and an empty list meant "send to nobody", so
 * realtime never worked at all in school, office and private chats, which are
 * the most common ones.
 *
 * This reads membership, not policy — "who is in this chat" is a fact. What each
 * role is allowed to see is still decided in the API.
 */
async function membersFromSql(
  collection: string,
  docId: string,
): Promise<number[]> {
  if (collection === COLLECTIONS.group) {
    const group = await sql.conversation_group.findFirst({
      where: { group_uuid: docId, deleted_at: null },
      select: { id: true },
    });
    if (!group) return [];
    return (await rosterOf(Number(group.id))).all;
  }

  if (collection === COLLECTIONS.conversation) {
    const conv = await sql.conversations.findFirst({
      where: { conversation_id: docId, deleted_at: null },
      select: { group_id: true, parent_id: true },
    });
    if (!conv?.group_id) return [];
    /**
     * A private conversation holds that one parent plus the whole school side —
     * only the other parents are excluded. The parent counts while they are
     * still the child's parent.
     */
    const roster = await rosterOf(Number(conv.group_id));
    const parentId = conv.parent_id != null ? Number(conv.parent_id) : null;
    const ids = [...roster.staff];
    if (parentId != null && roster.parents.includes(parentId)) {
      ids.push(parentId);
    }
    return [...new Set(ids)];
  }

  return [];
}

/**
 * Who is in a child's group today — the API's `currentGroupRoster`, read with
 * this process's own client.
 *
 * `group_member` is only ever added to, so on its own it went on signalling the
 * teachers the old app put into office groups, and parents unlinked from the
 * child. A signal carries no text, but every one of them made somebody's app
 * read its whole chat list again. The rule itself is shared, so the API and the
 * socket cannot drift apart about who is in a chat.
 */
async function rosterOf(groupId: number) {
  const group = await sql.conversation_group.findFirst({
    where: { id: groupId, deleted_at: null },
    select: { kid_id: true, group_type: true },
  });
  if (!group?.kid_id) return { all: [], staff: [], parents: [] };
  const kidId = group.kid_id;
  const isOffice = Number(group.group_type) === 2;

  const [members, admins, primary, seconds, teacherIds] = await Promise.all([
    sql.group_member.findMany({
      where: { group_id: BigInt(groupId), deleted_at: null },
      select: { user_id: true },
    }),
    sql.users.findMany({
      where: { role: { in: [1, 5] }, deleted_at: null },
      select: { id: true },
    }),
    sql.kid_parents.findMany({
      where: { kid_id: BigInt(kidId), deleted_at: null },
      select: { parent_user_id: true },
    }),
    sql.kid_second_parents.findMany({
      where: { kid_id: BigInt(kidId), deleted_at: null },
      select: { user_id: true },
    }),
    isOffice ? Promise.resolve<number[]>([]) : roomTeacherUserIds(kidId),
  ]);

  /* Parents are the parent role only — `kid_second_parents` has carried other
     accounts too, the same check the API's recipient lookup makes. */
  const candidates = [
    ...primary.map((p) => Number(p.parent_user_id)),
    ...seconds.map((p) => Number(p.user_id)),
  ].filter((n) => Number.isFinite(n) && n > 0);
  const parents = candidates.length
    ? await sql.users.findMany({
        where: {
          id: { in: candidates.map((n) => BigInt(n)) },
          role: 7,
          deleted_at: null,
        },
        select: { id: true },
      })
    : [];

  return currentRoster({
    memberIds: members.map((m) => Number(m.user_id)),
    adminIds: admins.map((a) => Number(a.id)),
    parentIds: parents.map((p) => Number(p.id)),
    teacherIds,
  });
}

/** The login ids of the teachers of a child's rooms (`room_teachers` holds teachers.id). */
async function roomTeacherUserIds(kidId: bigint): Promise<number[]> {
  const links = await sql.room_kids.findMany({
    where: { user_id: kidId, deleted_at: null },
    select: { room_id: true },
  });
  const roomIds = links
    .map((l) => l.room_id)
    .filter((id): id is bigint => id != null);
  if (roomIds.length === 0) return [];
  const teacherLinks = await sql.room_teachers.findMany({
    where: { room_id: { in: roomIds }, deleted_at: null },
    select: { user_id: true },
  });
  const teacherIds = teacherLinks
    .map((t) => t.user_id)
    .filter((id): id is bigint => id != null);
  if (teacherIds.length === 0) return [];
  const teachers = await sql.teachers.findMany({
    where: { id: { in: teacherIds }, deleted_at: null },
    select: { user_id: true },
  });
  return teachers
    .map((t) => Number(t.user_id))
    .filter((n) => Number.isFinite(n) && n > 0);
}

/* ------------------------------ membership -------------------------------- */

/**
 * Chat membership, remembered for a short while.
 *
 * Reading Firestore on every typing event would be wasteful: one person writing
 * one message sends "typing" several times, and each would cost a read. So read
 * once and reuse the answer for five minutes.
 *
 * Staleness is harmless here — the worst case is that a member who just joined
 * sees no typing indicator for five minutes. Membership that matters is decided
 * when a message is sent, where Firestore is read fresh.
 */
const MEMBERSHIP_TTL_MS = 5 * 60 * 1000;
const membershipCache = new Map<string, { members: number[]; at: number }>();

async function membersOf(collection: string, docId: string): Promise<number[]> {
  const key = `${collection}/${docId}`;
  const cached = membershipCache.get(key);
  if (cached && Date.now() - cached.at < MEMBERSHIP_TTL_MS) {
    return cached.members;
  }
  const doc = await db.collection(collection).doc(docId).get();
  let members = doc.exists ? participantsOf(doc.data() ?? {}) : [];
  if (members.length === 0) {
    members = await membersFromSql(collection, docId);
  }
  membershipCache.set(key, { members, at: Date.now() });
  return members;
}

/* --------------------------------- socket -------------------------------- */

/**
 * The HTTP server socket.io runs on, made here rather than by socket.io itself.
 *
 * Only so there is something to answer `/healthz`. Behind a load balancer, a
 * task is kept in rotation because it says it is alive; socket.io answers only
 * `/socket.io/*` and everything else falls through to a 404, which reads as a
 * task to kill — the service would be taken down and replaced forever, without
 * anything being wrong with it.
 */
const httpServer = createServer((req, res) => {
  const alive = req.url === "/healthz";
  res.writeHead(alive ? 200 : 404, { "content-type": "text/plain" });
  res.end(alive ? "ok" : "not found");
});

const io = new Server(httpServer, {
  cors: { origin: true, credentials: true },
  // Mobile networks sometimes block WebSocket; falling back to polling keeps
  // the connection alive.
  transports: ["websocket", "polling"],
});

interface SocketUser {
  id: number;
  name: string | null;
}

/**
 * Each socket's user comes from the JWT — the same token the rest of the API
 * uses.
 *
 * Nothing the client claims is trusted: the user id is taken from inside the
 * token, never from a field like `auth.userId`.
 */
io.use(async (socket: Socket, next) => {
  try {
    const token = String(
      (socket.handshake.auth as { token?: unknown })?.token ?? "",
    ).trim();
    if (!token) return next(new Error("unauthenticated"));

    const { payload } = await jwtVerify(token, AUTH_SECRET);
    const id = toNum(payload.sub);
    if (!id) return next(new Error("unauthenticated"));

    (socket.data as { user?: SocketUser }).user = {
      id,
      name: typeof payload.name === "string" ? payload.name : null,
    };
    return next();
  } catch {
    return next(new Error("unauthenticated"));
  }
});

io.on("connection", (socket: Socket) => {
  const user = (socket.data as { user: SocketUser }).user;
  /**
   * Every client joins exactly one room: its own.
   *
   * Rooms are not keyed by chat, because then the client would have to say which
   * chats it belongs to and the server would have to verify that claim every
   * time. An event reaches a user's room only after the server has itself
   * checked the document's members — there is no claim to make.
   */
  void socket.join(`user:${user.id}`);
  socket.emit("ready", { userId: user.id });

  // eslint-disable-next-line no-console -- this only runs in the server terminal
  console.log(
    `[socket] +${user.name ?? user.id} (${io.engine.clientsCount} connected)`,
  );
  socket.on("disconnect", (reason) => {
    // eslint-disable-next-line no-console -- same reason
    console.log(
      `[socket] -${user.name ?? user.id} (${reason}, ${io.engine.clientsCount} left)`,
    );
  });

  /**
   * "Someone is typing" — socket only, never stored.
   *
   * Putting this in Firestore would be the most expensive option possible: a
   * write per keystroke and a read for every member. The signal is meaningless
   * two seconds later, so persisting it is the wrong shape entirely.
   *
   * The sender's claim is not trusted — the server first checks that they are in
   * that chat, otherwise anyone could make their name appear as "typing" in any
   * conversation.
   */
  socket.on(
    "typing",
    async (payload: {
      collection?: unknown;
      doc_id?: unknown;
      is_typing?: unknown;
    }) => {
      const collection = String(payload?.collection ?? "");
      const docId = String(payload?.doc_id ?? "");
      if (!collection || !docId) return;
      // Only our own collections, so an arbitrary name cannot be used to probe
      // the rest of the database.
      if (!Object.values(COLLECTIONS).includes(collection as never)) return;

      try {
        const members = await membersOf(collection, docId);
        if (!members.includes(user.id)) return;

        for (const memberId of members) {
          if (memberId === user.id) continue;
          io.to(`user:${memberId}`).emit("chat:typing", {
            collection,
            doc_id: docId,
            user_id: user.id,
            name: user.name,
            is_typing: payload?.is_typing !== false,
          });
        }
      } catch (err) {
        console.error("[socket] typing failed", err);
      }
    },
  );
});

/* ------------------------------- listeners ------------------------------- */

interface ChangeEvent {
  /**
   * Firestore document id — what the client matches on.
   *
   * A ref like `school:164` is deliberately not sent: it differs per recipient
   * (one side calls the same admin chat `admin:324`, the other `admin:2`), and
   * rebuilding that mapping here would be a second place that could drift from
   * the real list. The document id is the same for everyone, and the thread
   * response returns that same `doc_id`.
   */
  collection: string;
  doc_id: string;
  message_count: number;
  last_activity: string | null;
  /**
   * Who wrote the last message, so a member's own message is not announced
   * back to them as new. Only sent to the chat's own members, who can read it.
   */
  sender_id: number | null;
  sender_name: string | null;
}

/**
 * Tell a chat's members that it changed.
 *
 * Members come from `membersOf`, not straight from the document, because kid
 * groups and private conversations carry no participant list and theirs comes
 * from MySQL. This used to read the document only, so those two kinds of chat
 * never emitted a single event.
 */
async function emitChange(
  collection: string,
  docId: string,
  data: DocumentData,
) {
  try {
    const members = await membersOf(collection, docId);
    if (members.length === 0) return;

    const last = data.last_message as DocumentData | undefined;
    const createdAt = last?.created_at as Timestamp | undefined;

    const event: ChangeEvent = {
      collection,
      doc_id: docId,
      message_count:
        typeof data.message_count === "number" ? data.message_count : 0,
      last_activity: createdAt?.toDate?.().toISOString() ?? null,
      // Messages store the writer as `user._id`; an older shape used `id`.
      sender_id: toNum(
        (last?.user as DocumentData | undefined)?._id ??
          (last?.user as DocumentData | undefined)?.id,
      ),
      sender_name: ((name) => (typeof name === "string" ? name : null))(
        (last?.user as DocumentData | undefined)?.name,
      ),
    };

    for (const userId of members) {
      io.to(`user:${userId}`).emit("chat:changed", event);
    }
  } catch (err) {
    console.error("[socket] emit failed", collection, docId, err);
  }
}

/**
 * The last state each chat was announced in.
 *
 * Two listeners run per collection, so one send can arrive twice — the same
 * document, the same contents. Comparing what was last sent collapses that into
 * one event, while a reaction (which moves only `last_updated`) still gets
 * through.
 */
const lastAnnounced = new Map<string, string>();

function signatureOf(data: DocumentData): string {
  const count = typeof data.message_count === "number" ? data.message_count : 0;
  const last = (data.last_message as DocumentData | undefined)?.created_at as
    | Timestamp
    | undefined;
  const touched = data.last_updated as Timestamp | undefined;
  return [count, last?.toMillis?.() ?? 0, touched?.toMillis?.() ?? 0].join("|");
}

function onDocChange(collection: string, doc: QueryDocumentSnapshot) {
  const data = doc.data();
  const key = `${collection}/${doc.id}`;
  const sig = signatureOf(data);
  if (lastAnnounced.get(key) === sig) return;
  lastAnnounced.set(key, sig);
  void emitChange(collection, doc.id, data);
}

/**
 * Watch a collection on two fields.
 *
 * `last_message.created_at` covers a new message. `last_updated` covers
 * everything that changes a message without adding one — a reaction, an edit,
 * a delete. Those live on documents inside the `messages` subcollection, so the
 * chat document's own fields never moved and this server saw nothing; the
 * change reached other people only when they reopened the chat.
 *
 * Firestore cannot OR two fields in one query, hence two listeners. Neither
 * costs anything at boot: both filter on "after this server started", so the
 * first snapshot is empty and only real changes are ever read.
 */
/** How long to wait before rebuilding a listener, and the ceiling for backoff. */
const LISTENER_RETRY_MS = 2_000;
const LISTENER_RETRY_MAX_MS = 60_000;

function watch(label: string, collection: string) {
  const handle = (snapshot: QuerySnapshot) => {
    for (const change of snapshot.docChanges()) {
      if (change.type === "removed") continue;
      onDocChange(collection, change.doc);
    }
  };

  /**
   * One listener that puts itself back when it dies.
   *
   * `onSnapshot`'s error callback is the **end** of that listener — the SDK
   * retries the stream underneath, but once it gives up and calls this, nothing
   * ever listens again. The old code only logged, so a stream lost to a laptop
   * sleeping or the network changing left this server permanently deaf: it kept
   * accepting sockets and answering typing events, so everything looked healthy,
   * while no message ever reached anybody again. The only cure was noticing and
   * restarting it by hand.
   *
   * Rebuilding also moves the window forward to now. The gap is deliberate:
   * whatever happened while the stream was down is history this server cannot
   * announce, and the clients refetch on reconnect anyway.
   */
  const listen = (
    field: string,
    build: () => Query,
    delay = LISTENER_RETRY_MS,
  ) => {
    let stop: (() => void) | null = null;
    const start = () => {
      stop = build().onSnapshot(handle, (err: Error) => {
        console.error(
          `[socket] ${label} listener died (${field})`,
          err.message,
        );
        stop?.();
        const next = Math.min(delay * 2, LISTENER_RETRY_MAX_MS);
        setTimeout(() => {
          console.warn(`[socket] ${label} listener rebuilding (${field})`);
          listen(field, build, next);
        }, delay);
      });
    };
    start();
  };

  // The window moves with each rebuild, so a listener that comes back does not
  // replay everything since the process started.
  listen("last_message.created_at", () =>
    db
      .collection(collection)
      .where("last_message.created_at", ">", Timestamp.now()),
  );
  listen("last_updated", () =>
    db.collection(collection).where("last_updated", ">", Timestamp.now()),
  );

  // eslint-disable-next-line no-console -- boot log, server terminal only
  console.log(`[socket] watching ${label} (${collection})`);
}

watch("staff", COLLECTIONS.staff);
watch("staffGroup", COLLECTIONS.staffGroup);
watch("admin", COLLECTIONS.admin);
watch("group", COLLECTIONS.group);
watch("conversation", COLLECTIONS.conversation);

// Attaching to a server does not start it — `new Server(PORT)` used to do both.
httpServer.listen(PORT, () => {
  // eslint-disable-next-line no-console -- boot log
  console.log(`[socket] listening on :${PORT}`);
});

startScheduler(env);
