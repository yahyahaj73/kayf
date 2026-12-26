import { createHash, randomBytes, timingSafeEqual } from "crypto";
import type { Extras } from "./extras";
import {
  buildKind,
  checkEmojis,
  KindBody,
  KindInput,
  MAX_ITEMS,
  TextEmoji,
} from "./kinds";
import { emojiRef, EmojiRef, isWithdrawn, packId } from "../stickers/catalog";
import { query, queryOne, transaction } from "../../db/pool";
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
} from "../../lib/http-error";
import { openJson, sealJson } from "../../lib/seal";
import { isOnline, notify } from "../chat/chat.realtime";
import { assertCanChat as assertFriends } from "../chat/chat.service";
import { notifyNewMessage, notifyReaction } from "../push/push.service";
import { defaultTimer } from "../account/privacy.routes";
import { dropFiles } from "./file-refs";

/**
 * Cloud chats (like Telegram): the server keeps the messages (sealed at rest)
 * and tells every device of both people about each change.
 */

export interface FileRef extends Extras {
  id: string;
  kind:
    "image" | "video" | "voice" | "videonote" | "audio" | "sticker" | "file";
  name: string;
  mime: string;
  size: number;
  width?: number;
  height?: number;
  duration?: number;
  once?: boolean;
  gallery?: boolean;
}

export interface Forwarded {
  /** Absent = «مُحوَّلة» only (the original sender's privacy choice). */
  name?: string;
  /** Present when the name may open the account. */
  userId?: string;
  /** With the link: their username, so the app can open «إضافة صديق». */
  username?: string;
}

export interface Body extends KindBody {
  text?: string;
  file?: FileRef;
  fwd?: Forwarded;
  storyReply?: boolean;
  call?: { video: boolean; outcome: string; dur?: number };
  system?: string;
  /** View-once already opened by the friend: the file is gone. */
  viewed?: boolean;
  /** «رد»: the message it answers. */
  replyTo?: string;
  /** «معدّلة»: when. */
  editedAt?: number;
  /** «الإيموجي المميز» inside the words. */
  emojis?: TextEmoji[];
  /** «التفاعل»: one per person; `id` = one of our emoji, `e` its plain form. */
  reactions?: Record<string, Reaction>;
}

export interface Reaction {
  e: string;
  id?: string;
}

/** What the answer shows of the answered message (never stored: gone when that one is deleted). */
export interface ReplyPreview {
  id: string;
  clientId: string;
  sender: string;
  kind: string;
  text?: string;
  file?: FileRef["kind"];
}

export interface MessageOut extends Omit<Body, "emojis" | "reactions"> {
  emojis?: (TextEmoji & Pick<EmojiRef, "kind" | "tint" | "pack">)[];
  reactions?: { user: string; e: string; ref?: EmojiRef }[];
  id: string;
  clientId: string;
  sender: string;
  kind: string;
  at: number;
  expiresAt: number | null;
  reply?: ReplyPreview;
}

interface Row {
  id: string;
  sender_id: string;
  client_id: string;
  kind: string;
  body: Buffer;
  created_at: Date;
  expires_at: Date | null;
}

/** Friends only; my own chat («الرسائل المحفوظة») is always open. */
async function assertCanChat(me: string, peer: string) {
  if (me !== peer) await assertFriends(me, peer);
}

export const pair = (a: string, b: string): [string, string] =>
  a < b ? [a, b] : [b, a];

/** As phones may see it: packs under our own name, withdrawn ones as a plain emoji. */
function tidy({ sticker, emojis, reactions, ...b }: Body) {
  const known = emojis?.flatMap((x) => {
    const ref = emojiRef(x.id);
    return ref
      ? [{ ...x, kind: ref.kind, pack: ref.pack, tint: ref.tint }]
      : [];
  });
  const felt = Object.entries(reactions ?? {}).map(([user, r]) => {
    const ref = r.id ? emojiRef(r.id) : undefined;
    return { user, e: r.e, ...(ref ? { ref } : {}) };
  });
  return {
    ...b,
    ...(sticker && !isWithdrawn(sticker.id)
      ? { sticker: { ...sticker, pack: packId(sticker.pack) } }
      : {}),
    ...(known?.length ? { emojis: known } : {}),
    ...(felt.length ? { reactions: felt } : {}),
  };
}

function toOut(r: Row): MessageOut {
  const body = tidy(openJson<Body>(r.body));
  return {
    ...body,
    id: r.id,
    clientId: r.client_id,
    sender: r.sender_id,
    kind: r.kind === "sticker" && !body.sticker ? "text" : r.kind,
    at: r.created_at.getTime(),
    expiresAt: r.expires_at ? r.expires_at.getTime() : null,
  };
}

/** Fills in what each answer answers. `viewer`: leaves out what they deleted on their side. */
async function withReplies(
  list: MessageOut[],
  viewer?: string,
): Promise<MessageOut[]> {
  const ids = [
    ...new Set(list.map((m) => m.replyTo).filter((x): x is string => !!x)),
  ];
  if (!ids.length) return list;
  const rows = await query<Row & { user_a: string; user_b: string }>(
    `SELECT m.* FROM messages m
      WHERE m.id = ANY ($1::uuid[]) AND (m.expires_at IS NULL OR m.expires_at > now())
        AND ($2::uuid IS NULL OR (
          NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.user_id = $2 AND h.message_id = m.id)
          AND m.created_at > COALESCE((SELECT cleared_at FROM chat_state
                WHERE user_id = $2 AND peer_id = CASE WHEN m.user_a = $2 THEN m.user_b ELSE m.user_a END), 'epoch')))`,
    [ids, viewer ?? null],
  );
  const found = new Map(
    rows.map((r) => {
      const b = openJson<Body>(r.body);
      const p: ReplyPreview = {
        id: r.id,
        clientId: r.client_id,
        sender: r.sender_id,
        kind: r.kind,
        ...(b.text ? { text: b.text.slice(0, 120) } : {}),
        ...(b.file ? { file: b.file.kind } : {}),
      };
      return [r.id, p];
    }),
  );
  return list.map((m) => {
    const reply = m.replyTo ? found.get(m.replyTo) : undefined;
    return reply ? { ...m, reply } : m;
  });
}

/** Tell every device of both people (the app updates the chat live). */
export function broadcast(
  me: string,
  peer: string,
  ev: string,
  data?: unknown,
) {
  notify(me, { type: "chat", peer, ev, data });
  if (peer !== me) notify(peer, { type: "chat", peer: me, ev, data });
}

/**
 * `noShare`: on for both while either side has it on. `noShareMine` / `noShareTheirs`:
 * who turned it on (both true: on from before sides were kept, either may end it).
 */
async function settingsOf(me: string, peer: string) {
  const [a, b] = pair(me, peer);
  const s = await queryOne<{
    timer_ms: string | null;
    no_share: boolean;
    no_share_a: boolean;
    no_share_b: boolean;
  }>(
    "SELECT timer_ms, no_share, no_share_a, no_share_b FROM chat_settings WHERE user_a = $1 AND user_b = $2",
    [a, b],
  );
  const mine = s ? (me === a ? s.no_share_a : s.no_share_b) : false;
  const theirs = s ? (me === a ? s.no_share_b : s.no_share_a) : false;
  const before = s?.no_share ?? false;
  return {
    timer: s?.timer_ms ? Number(s.timer_ms) : null,
    noShare: mine || theirs || before,
    noShareMine: mine || before,
    noShareTheirs: theirs,
  };
}

/** Stores a message and tells both sides. `push`: ring the friend's phones (real messages only). */
export async function insertMessage(
  me: string,
  peer: string,
  input: { clientId: string; kind: string; body: Body },
  opts: { push?: boolean; timer?: boolean; liveToken?: Buffer } = {},
): Promise<MessageOut> {
  const [a, b] = pair(me, peer);
  const timer =
    opts.timer === false ? null : (await settingsOf(me, peer)).timer;
  const row = await queryOne<Row>(
    `INSERT INTO messages (user_a, user_b, sender_id, client_id, kind, body, expires_at, file_id, live_until, live_token)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7::bigint IS NULL THEN NULL ELSE now() + ($7::bigint * interval '1 millisecond') END, $8, $9, $10)
     ON CONFLICT (sender_id, client_id) DO NOTHING
     RETURNING id, sender_id, client_id, kind, body, created_at, expires_at`,
    [
      a,
      b,
      me,
      input.clientId,
      input.kind,
      sealJson(input.body),
      timer,
      input.body.file?.id ?? null,
      input.body.place?.live ? new Date(input.body.place.live.until) : null,
      opts.liveToken ?? null,
    ],
  );
  if (!row) {
    // A retry of something already stored: same answer, no second notification.
    const old = await queryOne<Row>(
      "SELECT id, sender_id, client_id, kind, body, created_at, expires_at FROM messages WHERE sender_id = $1 AND client_id = $2",
      [me, input.clientId],
    );
    if (!old) throw conflict("DUPLICATE");
    return (await withReplies([toOut(old)]))[0]!;
  }
  const out = (await withReplies([toOut(row)]))[0]!;
  // A chat I had deleted comes back with the new message (Telegram does the same).
  broadcast(me, peer, "msg", out);
  if (
    opts.push &&
    peer !== me &&
    !isOnline(peer) &&
    !(await isArchived(peer, me))
  )
    void notifyNewMessage(me, peer).catch((e) =>
      console.error("push failed:", (e as Error).message),
    );
  return out;
}

/** What a forwarded copy shows about the original sender (their «الرسائل المحوّلة» choice). */
async function forwardedFrom(senderId: string): Promise<Forwarded> {
  const u = await queryOne<{
    display_name: string;
    forward_privacy: string;
    username: string | null;
  }>(
    "SELECT display_name, forward_privacy, username FROM users WHERE id = $1",
    [senderId],
  );
  if (!u || u.forward_privacy === "none") return {};
  return u.forward_privacy === "link"
    ? {
        name: u.display_name,
        userId: senderId,
        ...(u.username ? { username: u.username } : {}),
      }
    : { name: u.display_name };
}

export async function sendMessage(
  me: string,
  peer: string,
  input: {
    clientId: string;
    text?: string;
    file?: FileRef;
    storyReply?: boolean;
    forwardOf?: string;
    replyTo?: string;
    emojis?: TextEmoji[];
  } & KindInput,
): Promise<{ message: MessageOut; liveToken?: string }> {
  await assertCanChat(me, peer);
  let copied: { kind: string; body: KindBody } | undefined;
  let fwd: Forwarded | undefined;
  if (input.forwardOf) {
    // Forwarding: copy a message I can see. Not view-once, not from a chat with «تعطيل المشاركة».
    const src = await messageRow(me, input.forwardOf);
    if (await isHidden(me, src.id)) throw notFound("MESSAGE_NOT_FOUND");
    const b = openJson<Body>(src.body);
    if (b.file?.once || b.viewed || b.system || b.call)
      throw badRequest("CANNOT_FORWARD");
    if (b.place?.live) throw badRequest("CANNOT_FORWARD");
    if ((await settingsOf(me, src.peer)).noShare)
      throw forbidden("SHARING_DISABLED");
    input = {
      clientId: input.clientId,
      text: b.text,
      emojis: b.emojis,
      file: b.file,
      forwardOf: src.id,
    };
    if (!["text", "file"].includes(src.kind))
      copied = {
        kind: src.kind,
        body: {
          contact: b.contact,
          place: b.place,
          list: b.list,
          sticker: b.sticker,
        },
      };
    // Forwarding a forward keeps the first sender.
    fwd = b.fwd ?? (await forwardedFrom(src.sender_id));
  }
  const special = copied ?? (await buildKind(me, input));
  if (!input.text && !input.file && !special) throw badRequest("EMPTY_MESSAGE");
  if (input.file && special) throw badRequest("ONE_THING_PER_MESSAGE");
  if (input.replyTo) {
    const to = await messageRow(me, input.replyTo);
    // Only something in this chat; an answer to a deleted message is a plain one.
    if (to.peer !== peer || to.kind === "system")
      throw badRequest("CANNOT_REPLY");
  }
  if (input.file) {
    const f = await queryOne<{ owner_id: string; complete: boolean }>(
      "SELECT owner_id, complete FROM cloud_files WHERE id = $1",
      [input.file.id],
    );
    // My own upload; someone else's file only by really forwarding its message.
    const mayUse =
      f?.complete &&
      (f.owner_id === me ||
        (!!input.forwardOf &&
          !!(await queryOne(
            "SELECT 1 FROM cloud_file_access WHERE file_id = $1 AND user_id = $2",
            [input.file.id, me],
          ))));
    if (!mayUse) throw badRequest("FILE_NOT_READY");
    // The friend may download it from now on.
    await query(
      "INSERT INTO cloud_file_access (file_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [input.file.id, peer],
    );
  }
  await applyDefaultTimer(me, peer);
  const emojis = input.text ? checkEmojis(input.text, input.emojis) : undefined;
  const body: Body = {
    ...(input.text ? { text: input.text } : {}),
    ...(emojis ? { emojis } : {}),
    ...(input.file ? { file: input.file } : {}),
    ...(input.storyReply ? { storyReply: true } : {}),
    ...(fwd ? { fwd } : {}),
    ...(input.replyTo ? { replyTo: input.replyTo } : {}),
    ...(special?.body ?? {}),
  };
  const live = !!body.place?.live;
  // One «موقع مباشر» at a time in a chat.
  if (live) await endLiveOf(me, peer);
  const secret = live ? randomBytes(24) : undefined;
  const message = await insertMessage(
    me,
    peer,
    {
      clientId: input.clientId,
      kind: special?.kind ?? (input.file ? "file" : "text"),
      body,
    },
    { push: true, liveToken: secret && tokenHash(secret) },
  );
  return {
    message,
    ...(secret ? { liveToken: secret.toString("base64url") } : {}),
  };
}

// ---------------------------------------------------------------- changing a message

/** Changes a stored message and tells both sides. `fn` returns null for no change. */
async function changeBody(
  id: string,
  fn: (body: Body, row: Row) => Body | null,
  opts: { endLive?: boolean } = {},
): Promise<MessageOut | null> {
  const done = await transaction(async (db) => {
    const row = (
      await db.query<Row & { user_a: string; user_b: string }>(
        "SELECT * FROM messages WHERE id = $1 FOR UPDATE",
        [id],
      )
    ).rows[0];
    if (!row) return null;
    const next = fn(openJson<Body>(row.body), row);
    if (!next) return null;
    const body = sealJson(next);
    await db.query(
      `UPDATE messages SET body = $2${opts.endLive ? ", live_until = NULL, live_token = NULL" : ""} WHERE id = $1`,
      [id, body],
    );
    return { ...row, body };
  });
  if (!done) return null;
  const out = (await withReplies([toOut(done)]))[0]!;
  broadcast(
    done.sender_id,
    done.user_a === done.sender_id ? done.user_b : done.user_a,
    "update",
    out,
  );
  return out;
}

export const EDIT_MS = 48 * 3600_000;

/** «تعديل»: my own text, within two days (any time in my own chat). */
export async function editMessage(
  me: string,
  id: string,
  text: string,
  list?: TextEmoji[],
) {
  const r = await messageRow(me, id);
  if (r.sender_id !== me) throw forbidden("NOT_YOUR_MESSAGE");
  if (r.peer !== me) await assertCanChat(me, r.peer);
  if (r.kind !== "text" || openJson<Body>(r.body).fwd)
    throw badRequest("CANNOT_EDIT");
  if (r.peer !== me && Date.now() - r.created_at.getTime() > EDIT_MS)
    throw badRequest("TOO_LATE_TO_EDIT");
  const emojis = checkEmojis(text, list);
  const out = await changeBody(id, (b) =>
    b.text === text &&
    JSON.stringify(b.emojis ?? null) === JSON.stringify(emojis ?? null)
      ? null
      : { ...b, text, emojis, editedAt: Date.now() },
  );
  return out ?? toOut(r);
}

/** «التفاعل»: mine on this message (one at a time); null takes it away. */
export async function react(me: string, id: string, r: Reaction | null) {
  const row = await messageRow(me, id);
  if (row.kind === "system" || row.kind === "call")
    throw badRequest("CANNOT_REACT");
  if (row.peer !== me) await assertCanChat(me, row.peer);
  if (await isHidden(me, id)) throw notFound("MESSAGE_NOT_FOUND");
  const ref = r?.id ? emojiRef(r.id) : undefined;
  if (r?.id && !ref) throw badRequest("STICKER_NOT_FOUND");
  const next = r && (ref ? { e: ref.emoji, id: ref.id } : { e: r.e });
  const out = await changeBody(id, (b) => {
    const { [me]: before, ...others } = b.reactions ?? {};
    if (JSON.stringify(before ?? null) === JSON.stringify(next)) return null;
    return {
      ...b,
      reactions: next ? { ...others, [me]: next } : others,
    };
  });
  // Only the writer hears about it, and only when the app is closed there.
  if (
    out &&
    next &&
    row.sender_id !== me &&
    !isOnline(row.sender_id) &&
    !(await isArchived(row.sender_id, me))
  )
    void notifyReaction(me, row.sender_id).catch(() => undefined);
  return out ?? toOut(row);
}

/** «قائمة المهام»: either of us ticks a line or adds one. */
export async function changeList(
  me: string,
  id: string,
  c: { item?: string; done?: boolean; add?: string },
) {
  const r = await messageRow(me, id);
  await assertCanChat(me, r.peer);
  if (r.kind !== "list") throw badRequest("NOT_A_LIST");
  await changeBody(id, (b) => {
    const list = b.list!;
    let items = list.items.map((i) =>
      i.id === c.item && c.done !== undefined ? { ...i, done: c.done } : i,
    );
    if (c.add) {
      if (items.length >= MAX_ITEMS) throw badRequest("LIST_FULL");
      const next = Math.max(0, ...items.map((i) => Number(i.id))) + 1;
      items = [...items, { id: String(next), text: c.add, done: false }];
    }
    return {
      ...b,
      text: `☑️ ${list.title}\n${items.map((i) => `${i.done ? "✅" : "▫️"} ${i.text}`).join("\n")}`,
      list: { ...list, items },
    };
  });
}

// ---------------------------------------------------------------- «موقع مباشر»

const tokenHash = (secret: Buffer) =>
  createHash("sha256").update(secret).digest();

/** Over: the position is wiped from the server; the line stays («انتهى»). */
function endLive(id: string) {
  return changeBody(
    id,
    (b) =>
      b.place?.live && !b.place.live.ended
        ? {
            ...b,
            place: {
              lat: 0,
              lng: 0,
              live: {
                until: b.place.live.until,
                at: b.place.live.at,
                ended: true,
              },
            },
          }
        : null,
    { endLive: true },
  );
}

async function endLiveOf(me: string, peer: string) {
  const [a, b] = pair(me, peer);
  const rows = await query<{ id: string }>(
    "SELECT id FROM messages WHERE user_a = $1 AND user_b = $2 AND sender_id = $3 AND live_until IS NOT NULL",
    [a, b, me],
  );
  for (const r of rows) await endLive(r.id);
}

export async function stopLive(me: string, id: string) {
  const r = await messageRow(me, id);
  if (r.sender_id !== me) throw forbidden("NOT_YOUR_MESSAGE");
  await endLive(id);
}

/**
 * The sharing phone's service reports here: it works without the app being open,
 * so it carries a secret that moves this one message and nothing else.
 * False = over (the service stops).
 */
export async function moveLive(
  id: string,
  token: string,
  to: { lat: number; lng: number; acc?: number } | "stop",
): Promise<boolean> {
  const r = await queryOne<{
    user_a: string;
    user_b: string;
    sender_id: string;
    live_until: Date | null;
    live_token: Buffer | null;
  }>(
    "SELECT user_a, user_b, sender_id, live_until, live_token FROM messages WHERE id = $1",
    [id],
  );
  const given = tokenHash(Buffer.from(token, "base64url"));
  if (!r?.live_token || !timingSafeEqual(given, r.live_token)) return false;
  const peer = r.user_a === r.sender_id ? r.user_b : r.user_a;
  const allowed = await assertCanChat(r.sender_id, peer).then(
    () => true,
    () => false,
  );
  const active = await queryOne(
    "SELECT 1 FROM users WHERE id = $1 AND status = 'active'",
    [r.sender_id],
  );
  if (
    to === "stop" ||
    !allowed ||
    !active ||
    !r.live_until ||
    r.live_until.getTime() <= Date.now()
  ) {
    await endLive(id);
    return false;
  }
  const out = await changeBody(id, (b) =>
    b.place?.live && !b.place.live.ended
      ? { ...b, place: { ...to, live: { ...b.place.live, at: Date.now() } } }
      : null,
  );
  return !!out;
}

/** A brand-new chat takes the starter's «مؤقت المحادثة لكل المحادثات الجديدة». */
async function applyDefaultTimer(me: string, peer: string) {
  const [a, b] = pair(me, peer);
  if (
    await queryOne(
      "SELECT 1 FROM chat_settings WHERE user_a = $1 AND user_b = $2",
      [a, b],
    )
  )
    return;
  if (
    await queryOne(
      "SELECT 1 FROM messages WHERE user_a = $1 AND user_b = $2 LIMIT 1",
      [a, b],
    )
  )
    return;
  const timer = await defaultTimer(me);
  if (timer) await changeSettings(me, peer, { timer });
}

/** A line inside the chat (settings changed, screenshot…), written by the server. */
export function systemLine(me: string, peer: string, text: string) {
  return insertMessage(
    me,
    peer,
    {
      clientId: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind: "system",
      body: { system: text },
    },
    { timer: false },
  );
}

async function stateOf(me: string, peer: string) {
  return queryOne<{
    read_at: Date;
    cleared_at: Date;
    pinned_at: Date | null;
    archived: boolean;
    marked_unread: boolean;
  }>(
    "SELECT read_at, cleared_at, pinned_at, archived, marked_unread FROM chat_state WHERE user_id = $1 AND peer_id = $2",
    [me, peer],
  );
}

const VISIBLE = `m.user_a = $2 AND m.user_b = $3
   AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.user_id = $1 AND h.message_id = m.id)
   AND (m.expires_at IS NULL OR m.expires_at > now())
   AND m.created_at > COALESCE((SELECT cleared_at FROM chat_state WHERE user_id = $1 AND peer_id = $4), 'epoch')`;

/** A page of messages, newest first. `before` / `after`: ms timestamps. */
export async function listMessages(
  me: string,
  peer: string,
  opts: { before?: number; after?: number; limit: number },
) {
  const [a, b] = pair(me, peer);
  const params: unknown[] = [me, a, b, peer];
  let extra = "";
  if (opts.before) {
    params.push(new Date(opts.before));
    extra += ` AND m.created_at < $${params.length}`;
  }
  if (opts.after) {
    params.push(new Date(opts.after));
    extra += ` AND m.created_at > $${params.length}`;
  }
  params.push(opts.limit);
  const rows = await query<Row>(
    `SELECT m.id, m.sender_id, m.client_id, m.kind, m.body, m.created_at, m.expires_at
       FROM messages m WHERE ${VISIBLE}${extra}
      ORDER BY m.created_at DESC, m.id DESC LIMIT $${params.length}`,
    params,
  );
  // The friend's read mark → my ✓✓ (my own chat is always read).
  const st = peer === me ? null : await stateOf(peer, me);
  return {
    messages: await withReplies(rows.map(toOut), me),
    peerReadAt:
      peer === me ? Date.now() + 60_000 : st ? st.read_at.getTime() : 0,
  };
}

/** The chats list: last message, unread count, pinned / archived, mute. */
export async function listChats(me: string) {
  const rows = await query<
    Row & {
      peer: string;
      unread: number;
      pinned_at: Date | null;
      archived: boolean;
      locked: boolean;
      marked_unread: boolean;
      peer_read: Date | null;
      muted_until: Date | null;
      muted: boolean;
    }
  >(
    `WITH mine AS (
       SELECT m.*, CASE WHEN m.user_a = $1 THEN m.user_b ELSE m.user_a END AS peer
         FROM messages m
        WHERE (m.user_a = $1 OR m.user_b = $1)
          AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.user_id = $1 AND h.message_id = m.id)
          AND (m.expires_at IS NULL OR m.expires_at > now())
     ), visible AS (
       SELECT x.* FROM mine x
        LEFT JOIN chat_state s ON s.user_id = $1 AND s.peer_id = x.peer
        WHERE x.created_at > COALESCE(s.cleared_at, 'epoch')
     ), last AS (
       SELECT DISTINCT ON (peer) * FROM visible ORDER BY peer, created_at DESC, id DESC
     )
     SELECT l.id, l.sender_id, l.client_id, l.kind, l.body, l.created_at, l.expires_at, l.peer,
            (SELECT count(*)::int FROM visible v
              WHERE v.peer = l.peer AND v.sender_id <> $1 AND v.kind <> 'system'
                AND v.created_at > COALESCE(s.read_at, 'epoch')) AS unread,
            s.pinned_at, COALESCE(s.archived, false) AS archived, COALESCE(s.locked, false) AS locked, COALESCE(s.marked_unread, false) AS marked_unread,
            ps.read_at AS peer_read,
            mu.until AS muted_until, (mu.user_id IS NOT NULL AND (mu.until IS NULL OR mu.until > now())) AS muted
       FROM last l
       LEFT JOIN chat_state s ON s.user_id = $1 AND s.peer_id = l.peer
       LEFT JOIN chat_state ps ON ps.user_id = l.peer AND ps.peer_id = $1
       LEFT JOIN chat_mutes mu ON mu.user_id = $1 AND mu.friend_id = l.peer
      ORDER BY l.created_at DESC`,
    [me],
  );
  // Emptied with «مسح السجل»: still in the list, without messages.
  const empty = await query<{
    peer: string;
    at: Date;
    pinned_at: Date | null;
    archived: boolean;
    locked: boolean;
    marked_unread: boolean;
    muted: boolean;
  }>(
    `SELECT s.peer_id AS peer, s.cleared_at AS at, s.pinned_at, s.archived, s.locked, s.marked_unread,
            (mu.user_id IS NOT NULL AND (mu.until IS NULL OR mu.until > now())) AS muted
       FROM chat_state s
       LEFT JOIN chat_mutes mu ON mu.user_id = $1 AND mu.friend_id = s.peer_id
      WHERE s.user_id = $1 AND (s.kept OR s.locked) AND s.cleared_at IS NOT NULL AND s.peer_id <> ALL($2::uuid[])`,
    [me, rows.map((r) => r.peer)],
  );
  const kept = empty.map((r) => ({
    peer: r.peer,
    last: {
      id: `empty-${r.peer}`,
      clientId: `empty-${r.peer}`,
      sender: me,
      kind: "system",
      at: r.at.getTime(),
      system: "لا توجد رسائل",
    },
    unread: 0,
    markedUnread: r.marked_unread,
    pinnedAt: r.pinned_at ? r.pinned_at.getTime() : null,
    archived: r.archived,
    locked: r.locked,
    muted: r.muted,
    peerReadAt: 0,
  }));
  const chats = rows.map((r) => ({
    peer: r.peer,
    last: toOut(r),
    unread: r.unread,
    markedUnread: r.marked_unread,
    pinnedAt: r.pinned_at ? r.pinned_at.getTime() : null,
    archived: r.archived,
    locked: r.locked,
    muted: r.muted,
    peerReadAt:
      r.peer === me
        ? Date.now() + 60_000
        : r.peer_read
          ? r.peer_read.getTime()
          : 0,
  }));
  return [...chats, ...kept];
}

async function upsertState(
  me: string,
  peer: string,
  set: string,
  params: unknown[],
) {
  await query(
    `INSERT INTO chat_state (user_id, peer_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [me, peer],
  );
  await query(
    `UPDATE chat_state SET ${set} WHERE user_id = $1 AND peer_id = $2`,
    [me, peer, ...params],
  );
}

/** Read up to now (or a message time): the friend sees ✓✓, my other devices clear the badge. */
export async function markRead(me: string, peer: string, upTo?: number) {
  const at = upTo ? new Date(Math.min(upTo, Date.now())) : new Date();
  await upsertState(
    me,
    peer,
    "read_at = GREATEST(read_at, $3), marked_unread = false",
    [at],
  );
  notify(me, { type: "chat", peer, ev: "state" });
  if (peer === me) return;
  notify(peer, {
    type: "chat",
    peer: me,
    ev: "read",
    data: { at: at.getTime() },
  });
}

export const PIN_LIMIT = 5;

export async function setState(
  me: string,
  peer: string,
  s: {
    pinned?: boolean;
    archived?: boolean;
    unread?: boolean;
    locked?: boolean;
  },
) {
  if (s.pinned === true) {
    const n = await queryOne<{ n: number }>(
      "SELECT count(*)::int AS n FROM chat_state WHERE user_id = $1 AND pinned_at IS NOT NULL AND peer_id <> $2",
      [me, peer],
    );
    if ((n?.n ?? 0) >= PIN_LIMIT) throw conflict("PIN_LIMIT");
    await upsertState(me, peer, "pinned_at = COALESCE(pinned_at, now())", []);
  } else if (s.pinned === false)
    await upsertState(me, peer, "pinned_at = NULL", []);
  if (s.archived !== undefined)
    // An archived chat leaves the pinned ones.
    await upsertState(
      me,
      peer,
      "archived = $3, pinned_at = CASE WHEN $3 THEN NULL ELSE pinned_at END",
      [s.archived],
    );
  if (s.locked !== undefined)
    await upsertState(me, peer, "locked = $3", [s.locked]);
  if (s.unread !== undefined)
    await upsertState(me, peer, "marked_unread = $3", [s.unread]);
  notify(me, { type: "chat", peer, ev: "state" });
}

/** Archived chats are silent (no push), like a mute that stays until unarchived. */
export async function isArchived(me: string, peer: string) {
  return !!(await queryOne(
    "SELECT 1 FROM chat_state WHERE user_id = $1 AND peer_id = $2 AND archived",
    [me, peer],
  ));
}

async function messageRow(me: string, id: string) {
  const r = await queryOne<Row & { user_a: string; user_b: string }>(
    "SELECT id, user_a, user_b, sender_id, client_id, kind, body, created_at, expires_at FROM messages WHERE id = $1",
    [id],
  );
  if (!r || (r.user_a !== me && r.user_b !== me))
    throw notFound("MESSAGE_NOT_FOUND");
  return { ...r, peer: r.user_a === me ? r.user_b : r.user_a };
}

/**
 * «حذف من عندي» hides it for me (all my devices). «حذف من عند الجميع»: only my own
 * messages, no time limit, no trace left on either side (like Telegram).
 */
export async function deleteMessage(me: string, id: string, everyone: boolean) {
  const r = await messageRow(me, id);
  if (r.peer === me) everyone = true;
  if (everyone) {
    if (r.sender_id !== me) throw forbidden("NOT_YOUR_MESSAGE");
    const gone = await query<{ file_id: string | null }>(
      "DELETE FROM messages WHERE id = $1 RETURNING file_id",
      [id],
    );
    await dropFiles(gone.map((g) => g.file_id));
    broadcast(me, r.peer, "del", { id });
  } else {
    await query(
      "INSERT INTO message_hidden (user_id, message_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [me, id],
    );
    notify(me, { type: "chat", peer: r.peer, ev: "del", data: { id } });
  }
}

/**
 * Delete the whole chat for me; `both`: also every message I sent (their own
 * messages stay on their side).
 */
export async function deleteChat(me: string, peer: string, both: boolean) {
  await upsertState(
    me,
    peer,
    "cleared_at = now(), pinned_at = NULL, archived = false, marked_unread = false, kept = false, locked = false",
    [],
  );
  // My own chat has no other side: deleting it deletes the messages.
  if (both || peer === me) {
    const [a, b] = pair(me, peer);
    const gone = await query<{ file_id: string | null }>(
      "DELETE FROM messages WHERE user_a = $1 AND user_b = $2 AND sender_id = $3 RETURNING file_id",
      [a, b, me],
    );
    await dropFiles(gone.map((g) => g.file_id));
    if (peer !== me) notify(peer, { type: "chat", peer: me, ev: "reload" });
  }
  notify(me, { type: "chat", peer, ev: "reload" });
}

/** «مسح السجل»: empty the chat for me but keep it in the list. */
export async function clearHistory(me: string, peer: string) {
  await upsertState(
    me,
    peer,
    "cleared_at = now(), marked_unread = false, kept = true",
    [],
  );
  notify(me, { type: "chat", peer, ev: "reload" });
}

export async function chatSettings(me: string, peer: string) {
  return settingsOf(me, peer);
}

const TIMER_TEXT: Record<number, string> = {
  3600000: "ساعة",
  86400000: "يوم",
  604800000: "أسبوع",
  2592000000: "شهر",
  15552000000: "6 شهور",
  31536000000: "سنة",
};

/**
 * «مؤقت المحادثة» is shared by both. «تعطيل المشاركة»: each side changes only its
 * own, so what one turned on the other can't turn off. A line in the chat for each.
 */
export async function changeSettings(
  me: string,
  peer: string,
  s: { timer?: number | null; noShare?: boolean },
) {
  await assertCanChat(me, peer);
  const [a, b] = pair(me, peer);
  const cur = await settingsOf(me, peer);
  await query(
    "INSERT INTO chat_settings (user_a, user_b) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [a, b],
  );
  const timer = s.timer !== undefined && s.timer !== cur.timer;
  const share = s.noShare !== undefined && s.noShare !== cur.noShareMine;
  if (timer)
    await query(
      "UPDATE chat_settings SET timer_ms = $3, updated_at = now() WHERE user_a = $1 AND user_b = $2",
      [a, b, s.timer],
    );
  if (share)
    await query(
      `UPDATE chat_settings SET ${me === a ? "no_share_a" : "no_share_b"} = $3, no_share = no_share AND $3, updated_at = now()
       WHERE user_a = $1 AND user_b = $2`,
      [a, b, s.noShare],
    );
  if (timer)
    await systemLine(
      me,
      peer,
      s.timer
        ? `فعّل مؤقت المحادثة: ${TIMER_TEXT[s.timer] ?? ""}`.trim()
        : "أوقف مؤقت المحادثة",
    );
  if (share)
    await systemLine(
      me,
      peer,
      s.noShare
        ? "فعّل تعطيل المشاركة"
        : cur.noShareTheirs
          ? "أوقف تعطيل المشاركة من جهته"
          : "أوقف تعطيل المشاركة",
    );
  const now = await settingsOf(me, peer);
  notify(me, { type: "chat", peer, ev: "settings", data: now });
  if (peer !== me)
    notify(peer, {
      type: "chat",
      peer: me,
      ev: "settings",
      data: await settingsOf(peer, me),
    });
  return now;
}

/** The friend opened a view-once photo / video / voice: it's gone for both. */
export async function viewed(me: string, id: string) {
  const r = await messageRow(me, id);
  const body = openJson<Body>(r.body);
  if (r.sender_id === me || !body.file?.once || body.viewed) return;
  const fileId = body.file.id;
  const next: Body = { ...body, viewed: true, file: { ...body.file, id: "" } };
  await query("UPDATE messages SET body = $2, file_id = NULL WHERE id = $1", [
    id,
    sealJson(next),
  ]);
  await dropFiles([fileId]);
  broadcast(me, r.peer, "update", toOut({ ...r, body: sealJson(next) }));
}

/** Screenshot / screen recording in a chat with «تعطيل المشاركة»: the friend is told. */
export async function capture(
  me: string,
  peer: string,
  what: "screenshot" | "recording",
  story = false,
) {
  await assertCanChat(me, peer);
  if (story) {
    // A screenshot of the friend's story: they always hear about it (like Snapchat).
    await systemLine(
      me,
      peer,
      what === "screenshot" ? "التقط شاشة قصتك" : "سجّل شاشة قصتك",
    );
    return;
  }
  if (!(await settingsOf(me, peer)).noShare) return;
  await systemLine(
    me,
    peer,
    what === "screenshot" ? "حاول التقاط الشاشة" : "حاول تسجيل الشاشة",
  );
}

async function isHidden(me: string, id: string) {
  return !!(await queryOne(
    "SELECT 1 FROM message_hidden WHERE user_id = $1 AND message_id = $2",
    [me, id],
  ));
}

/** Every minute: messages past «مؤقت المحادثة» are gone for good, and finished live locations are wiped. */
export async function purgeExpired() {
  const over = await query<{ id: string }>(
    "SELECT id FROM messages WHERE live_until < now() LIMIT 200",
  );
  for (const m of over) await endLive(m.id);
  const gone = await query<{ file_id: string | null }>(
    "DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at < now() RETURNING file_id",
  );
  await dropFiles(gone.map((g) => g.file_id));
}
