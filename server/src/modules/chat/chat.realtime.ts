import { IncomingMessage, Server } from "http";
import { WebSocket, WebSocketServer } from "ws";
import { queryOne } from "../../db/pool";
import { verifyAccessToken } from "../../lib/tokens";

/**
 * Live channel for an open app: "you have a new message", "delivered",
 * "typing…". It carries no message content — the app fetches ciphertext
 * from the mailbox over HTTPS. The first frame must authenticate.
 */
type Socket = WebSocket & { alive?: boolean; sid?: string };
const online = new Map<string, Set<Socket>>();
let presenceHook: (userId: string, online: boolean) => void = () => undefined;

/** Called when a user's first app connects or last app disconnects. */
export function onPresenceChange(
  fn: (userId: string, online: boolean) => void,
) {
  presenceHook = fn;
}

/** A session ended from «الجلسات»: drop its live connections now. */
export function closeSessionSockets(sid: string) {
  for (const set of online.values())
    for (const ws of set) if (ws.sid === sid) ws.close(4001, "session ended");
}

/**
 * Suspended, deleted, new password: every live connection of the account ends
 * now. `mine` = the phone that asked: a moment later, once it has its new
 * session (closed at once, it would try the old one and be signed out).
 */
export function closeUserSockets(userId: string, mine?: string) {
  for (const ws of online.get(userId) ?? []) {
    const end = () => ws.close(4001, "session ended");
    if (mine && ws.sid === mine) setTimeout(end, 15_000).unref();
    else end();
  }
}
const AUTH_TIMEOUT_MS = 10_000;
const PING_MS = 25_000;

export type RealtimeEvent =
  | { type: "message" }
  | { type: "receipt" }
  | { type: "typing"; from: string }
  | { type: "presence"; user: string }
  /** Friends or friend requests changed: the app reloads names / the request count. */
  | { type: "friends" }
  /** Cloud chats: something changed in the chat with `peer` (the app refetches or applies it). */
  | { type: "chat"; peer: string; ev: string; data?: unknown }
  /** «مكتبة الملصقات والإيموجي» or a «توثيق» changed: ask again. */
  | { type: "library" }
  /** Call signalling, relayed to every device of the account. */
  | { type: "call"; from: string; data: unknown }
  /** Group calls: ringing, who is in the room, ended. */
  | {
      type: "group";
      ev: "ring" | "room" | "stop" | "answered" | "end";
      room: unknown;
      from?: string;
      move?: string;
      dev?: string;
    };

export function notify(userId: string, event: RealtimeEvent) {
  const sockets = online.get(userId);
  if (!sockets) return;
  const frame = JSON.stringify(event);
  for (const ws of sockets)
    if (ws.readyState === WebSocket.OPEN) ws.send(frame);
}

/** To everybody whose app is open. */
export function notifyAll(event: RealtimeEvent) {
  for (const userId of online.keys()) notify(userId, event);
}

export const isOnline = (userId: string) => (online.get(userId)?.size ?? 0) > 0;

async function authenticate(
  token: unknown,
): Promise<{ userId: string; sid?: string } | null> {
  if (typeof token !== "string") return null;
  try {
    const p = verifyAccessToken(token);
    const u = await queryOne<{
      id: string;
      status: string;
      token_version: number;
    }>("SELECT id, status, token_version FROM users WHERE id = $1", [p.sub]);
    if (!u || u.status !== "active" || u.token_version !== p.ver) return null;
    if (
      p.sid &&
      !(await queryOne(
        "SELECT 1 FROM sessions WHERE id = $1 AND revoked_at IS NULL",
        [p.sid],
      ))
    )
      return null;
    return { userId: u.id, sid: p.sid };
  } catch {
    return null;
  }
}

export function attachRealtime(
  server: Server,
  onTyping: (from: string, to: string) => Promise<void>,
) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 });

  server.on("upgrade", (req: IncomingMessage, socket, head) => {
    // A broken connection or a nonsense address must never stop the server.
    socket.on("error", () => socket.destroy());
    if ((req.url ?? "").split("?")[0] !== "/api/chat/ws") {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) =>
      wss.emit("connection", ws, req),
    );
  });

  wss.on("connection", (ws: Socket) => {
    let userId: string | null = null;
    let asked = false;
    ws.alive = true;
    // Without this, a bad or oversized frame would end the whole server.
    ws.on("error", () => ws.terminate());
    const authTimer = setTimeout(
      () => !userId && ws.close(4001, "auth"),
      AUTH_TIMEOUT_MS,
    );
    ws.on("pong", () => (ws.alive = true));

    ws.on("message", async (raw) => {
      let msg: { type?: string; token?: unknown; to?: unknown };
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!userId) {
        if (msg.type !== "auth" || asked) return ws.close(4001, "auth");
        asked = true;
        const who = await authenticate(msg.token);
        if (!who) return ws.close(4001, "auth");
        // Lost meanwhile: it must not count as «online» (that would silence notifications).
        if (ws.readyState !== WebSocket.OPEN) return;
        userId = who.userId;
        ws.sid = who.sid;
        clearTimeout(authTimer);
        const first = !online.has(userId);
        if (first) online.set(userId, new Set());
        online.get(userId)!.add(ws);
        if (first) presenceHook(userId, true);
        ws.send(JSON.stringify({ type: "ready" }));
        return;
      }
      if (
        msg.type === "typing" &&
        typeof msg.to === "string" &&
        /^[0-9a-f-]{36}$/i.test(msg.to)
      ) {
        onTyping(userId, msg.to).catch(() => undefined);
      }
    });

    ws.on("close", () => {
      clearTimeout(authTimer);
      if (userId) {
        online.get(userId)?.delete(ws);
        if (online.get(userId)?.size === 0) {
          online.delete(userId);
          presenceHook(userId, false);
        }
      }
    });
  });

  // Keep connections alive through proxies; drop dead ones.
  const pinger = setInterval(() => {
    for (const ws of wss.clients as Set<Socket>) {
      if (ws.alive === false) {
        ws.terminate();
        continue;
      }
      ws.alive = false;
      ws.ping();
    }
  }, PING_MS);
  wss.on("close", () => clearInterval(pinger));
  return wss;
}
