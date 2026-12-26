import { ClientInfo } from "../../lib/client-info";
import { locate } from "../../lib/geo";
import { createHash } from "crypto";
import { appendFile } from "fs/promises";
import webpush from "web-push";
import { config } from "../../config";
import { query, queryOne } from "../../db/pool";
import { nameFor, isMuted } from "../social/social.service";
import { declineSecret } from "../calls/decline";
import { Fcm } from "./fcm";
import { vapid } from "./vapid";

/**
 * "New message from X" notifications. Only the sender's display name is sent
 * (to Google / Apple / the browser vendor); message content never leaves the
 * encrypted mailbox.
 */
webpush.setVapidDetails(config.push.contact, vapid.publicKey, vapid.privateKey);

let fcm: Fcm | null = null;
if (config.push.firebaseServiceAccount) {
  try {
    fcm = new Fcm(config.push.firebaseServiceAccount);
  } catch (e) {
    console.error("Android notifications are off:", (e as Error).message);
  }
}

export const pushConfig = () => ({
  webPushKey: vapid.publicKey,
  android: !!fcm,
});

type Sub = {
  id: string;
  kind: "fcm" | "webpush";
  token: string;
  p256dh: string | null;
  auth: string | null;
  native_calls: boolean;
  /** The phone holds two accounts: the notification says which one it is for. */
  shared: boolean;
  account: string;
  user_id: string;
};

export type NewSub =
  | { kind: "fcm"; token: string; nativeCalls?: boolean }
  | { kind: "webpush"; endpoint: string; p256dh: string; auth: string };

/**
 * Ties this device's push address to the signed-in session. It is taken away
 * from anyone else, except my `other` account on the same phone.
 */
export async function register(
  userId: string,
  sessionId: string | undefined,
  s: NewSub,
  other?: string,
) {
  const token = s.kind === "fcm" ? s.token : s.endpoint;
  await query(
    "DELETE FROM push_subscriptions WHERE token = $1 AND user_id <> $2 AND user_id IS DISTINCT FROM $3::uuid",
    [token, userId, other ?? null],
  );
  await query(
    `INSERT INTO push_subscriptions (user_id, session_id, kind, token, p256dh, auth, native_calls)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (token, user_id) DO UPDATE SET session_id = $2, kind = $3, p256dh = $5, auth = $6, native_calls = $7`,
    [
      userId,
      sessionId ?? null,
      s.kind,
      token,
      s.kind === "webpush" ? s.p256dh : null,
      s.kind === "webpush" ? s.auth : null,
      s.kind === "fcm" && s.nativeCalls === true,
    ],
  );
  // One address per session: a new token replaces the old one.
  if (sessionId) {
    await query(
      "DELETE FROM push_subscriptions WHERE session_id = $1 AND token <> $2",
      [sessionId, token],
    );
  }
}

export async function unregister(
  userId: string,
  sessionId: string | undefined,
) {
  if (sessionId)
    await query(
      "DELETE FROM push_subscriptions WHERE user_id = $1 AND session_id = $2",
      [userId, sessionId],
    );
}

export interface Note {
  title: string;
  /** Who it is from: the title when the phone holds two accounts («أحمد ← سارة»). */
  from?: string;
  body: string;
  tag: string;
  /** An incoming call: ringtone channel, short life. */
  call?: boolean;
  /** For Android builds that show the call themselves (data push, no notification). */
  ring?: Record<string, string>;
  /** What tapping it opens in the app. */
  open?: "requests";
}

/** Web Push allows 32 characters here; newer ones with the same topic replace older ones. */
const topicOf = (tag: string) =>
  createHash("sha256").update(tag).digest("base64url").slice(0, 32);

async function deliver(sub: Sub, note: Note) {
  const { ring, from, ...plain } = note;
  const n = {
    ...plain,
    ...(sub.shared
      ? {
          title: `${from ?? "كيف"} ← ${sub.account}`,
          tag: `${note.tag}@${sub.user_id}`,
          account: sub.account,
        }
      : {}),
    // Tapping it opens the account it is for.
    to: sub.user_id,
    ...(ring && sub.native_calls
      ? {
          ring: {
            ...ring,
            kayf_to: sub.user_id,
            ...(sub.shared ? { kayf_account: sub.account } : {}),
          },
        }
      : {}),
  };
  if (config.push.testLog) {
    await appendFile(
      config.push.testLog,
      JSON.stringify({ kind: sub.kind, token: sub.token, ...n }) + "\n",
    );
    return "ok" as const;
  }
  if (sub.kind === "fcm")
    return fcm ? fcm.send(sub.token, n) : ("error" as const);
  try {
    await webpush.sendNotification(
      {
        endpoint: sub.token,
        keys: { p256dh: sub.p256dh ?? "", auth: sub.auth ?? "" },
      },
      JSON.stringify(n),
      { TTL: n.call ? 45 : 86400, urgency: "high", topic: topicOf(n.tag) },
    );
    return "ok" as const;
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    return status === 404 || status === 410
      ? ("gone" as const)
      : ("error" as const);
  }
}

/** «X تفاعل مع رسالتك»: no word about which message or how. */
export async function notifyReaction(fromId: string, toId: string) {
  if (await isMuted(toId, fromId)) return;
  const locked = await queryOne(
    "SELECT 1 FROM chat_state WHERE user_id = $1 AND peer_id = $2 AND locked",
    [toId, fromId],
  );
  const name = locked ? null : await nameFor(toId, fromId);
  await sendTo(toId, {
    title: "كيف",
    ...(name ? { from: name } : {}),
    body: name ? `${name} تفاعل مع رسالتك` : "تفاعل جديد على رسالتك",
    tag: `chat-${fromId}`,
  });
}

/** Called when a message is stored for someone who isn't in the app right now. */
export async function notifyNewMessage(senderId: string, recipientId: string) {
  // «كتم»: the message still arrives, silently.
  if (await isMuted(recipientId, senderId)) return;
  // The name the recipient gave this friend, if any.
  const name = await nameFor(recipientId, senderId);
  // «قفل المحادثة»: not a word about who wrote.
  const locked = await queryOne(
    "SELECT 1 FROM chat_state WHERE user_id = $1 AND peer_id = $2 AND locked",
    [recipientId, senderId],
  );
  if (locked)
    return sendTo(recipientId, {
      title: "كيف",
      body: "رسالة جديدة",
      tag: `chat-${senderId}`,
    });
  await sendTo(recipientId, {
    title: "كيف",
    from: name ?? "صديق",
    body: `رسالة جديدة من ${name ?? "صديق"}`,
    tag: `chat-${senderId}`,
  });
}

/** «طلب صداقة جديد من …» / «… قبل طلب صداقتك». Declines never notify. */
export async function notifyFriendEvent(
  kind: "request" | "accepted",
  fromId: string,
  toId: string,
) {
  const name = (await nameFor(toId, fromId)) ?? "شخص";
  const body =
    kind === "request" ? `طلب صداقة جديد من ${name}` : `${name} قبل طلب صداقتك`;
  await sendTo(toId, {
    title: "كيف",
    from: name,
    body,
    tag: `friend-${fromId}`,
    ...(kind === "request" ? { open: "requests" as const } : {}),
  });
}

/** «X نشر قصة جديدة» to each friend in the audience (not to those who muted X). */
export async function notifyStory(ownerId: string, audience: string[]) {
  for (const toId of audience) {
    if (await isMuted(toId, ownerId)) continue;
    const name = (await nameFor(toId, ownerId)) ?? "صديقك";
    await sendTo(toId, {
      title: "كيف",
      from: name,
      body: `${name} نشر قصة جديدة`,
      tag: `story-${ownerId}`,
    }).catch(() => undefined);
  }
}

/** «تسجيل دخول جديد»: every device of the account hears about a new sign-in. */
export async function notifyNewLogin(userId: string, info: ClientInfo) {
  const where = await locate(info.ip);
  const device = info.deviceName || info.platform || "جهاز جديد";
  const place = [where.city, where.country].filter(Boolean).join("، ");
  await sendTo(userId, {
    title: "كيف",
    body: `تسجيل دخول جديد إلى حسابك: ${device}${place ? ` · ${place}` : ""}. إذا ما كنت أنت، أنهِ الجلسة من «الأجهزة».`,
    tag: `login-${Date.now()}`,
  });
}

/** «📞 مكالمة من …»: rings on the `calls` channel; useless after ~45 s. */
export async function notifyCall(
  callerId: string,
  calleeId: string,
  o: {
    callId?: string;
    video?: boolean;
    group?: boolean;
    /** What «رفض» on the notification does. */
    decline?: () => void;
    /** The phone says it rings (the app is closed there). */
    ringing?: () => void;
  },
) {
  const name = (await nameFor(calleeId, callerId)) ?? "صديق";
  await sendTo(calleeId, {
    title: "كيف",
    from: name,
    body: o.group
      ? `${o.video ? "📹" : "📞"} مكالمة جماعية من ${name}`
      : o.video
        ? `📹 مكالمة فيديو من ${name}`
        : `📞 مكالمة من ${name}`,
    tag: `call-${callerId}`,
    call: true,
    ...(o.callId && o.decline
      ? {
          ring: {
            kayf: "call",
            kayf_id: o.callId,
            kayf_name: name,
            kayf_video: o.video ? "1" : "0",
            kayf_group: o.group ? "1" : "0",
            kayf_decline: declineSecret(
              o.callId,
              calleeId,
              o.decline,
              o.ringing,
            ),
          },
        }
      : {}),
  });
}

/** Answered, declined or cancelled: phones that draw the call themselves stop ringing. */
export async function notifyCallEnd(userId: string, callId: string) {
  await sendTo(
    userId,
    {
      title: "",
      body: "",
      tag: `end-${callId}`,
      call: true,
      ring: { kayf: "call_end", kayf_id: callId },
    },
    true,
  );
}

async function sendTo(recipientId: string, n: Note, nativeOnly = false) {
  const subs = await query<Sub>(
    `SELECT p.id, p.kind, p.token, p.p256dh, p.auth, p.native_calls, p.user_id, u.display_name AS account,
            EXISTS (SELECT 1 FROM push_subscriptions q LEFT JOIN sessions t ON t.id = q.session_id
                     WHERE q.token = p.token AND q.user_id <> p.user_id
                       AND (q.session_id IS NULL OR t.revoked_at IS NULL)) AS shared
       FROM push_subscriptions p
       JOIN users u ON u.id = p.user_id AND u.status = 'active'
       LEFT JOIN sessions s ON s.id = p.session_id
      WHERE p.user_id = $1 AND (p.session_id IS NULL OR s.revoked_at IS NULL)
        AND (p.native_calls OR NOT $2)`,
    [recipientId, nativeOnly],
  );
  if (subs.length === 0) return;
  await Promise.all(
    subs.map(async (sub) => {
      const result = await deliver(sub, n).catch(() => "error" as const);
      if (result === "gone")
        await query("DELETE FROM push_subscriptions WHERE id = $1", [sub.id]);
      else if (result === "ok")
        await query(
          "UPDATE push_subscriptions SET last_ok_at = now() WHERE id = $1",
          [sub.id],
        );
    }),
  );
}
