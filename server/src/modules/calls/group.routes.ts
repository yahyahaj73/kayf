import { randomBytes } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { query, queryOne } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { HttpError } from "../../lib/http-error";
import { parse, uuidSchema } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import { mayCall } from "../account/privacy.routes";
import { notify } from "../chat/chat.realtime";
import { notifyCall, notifyCallEnd } from "../push/push.service";
import { usageThisMonth } from "./usage";
import * as sfu from "./sfu";

/**
 * Group calls (up to 8). Rooms live in memory: who is in, who is ringing, and
 * which SFU tracks belong to whom. Phones never name a track themselves: they
 * ask for "the voice / picture of this member" and only members of the same
 * room get it.
 */
export const groupCallsRouter = Router();
groupCallsRouter.use(requireAuth, requirePasswordSet);

export const MAX_MEMBERS = 8;
const RING_MS = 45_000;
/** A phone says "still here" every 20 s; silent for this long = gone. */
const GONE_MS = 65_000;

type Kind = "audio" | "video";
interface Member {
  id: string;
  name: string;
  dev: string;
  muted: boolean;
  screen: boolean;
  seen: number;
  /** The session this phone receives everyone on. */
  recv: string | null;
  tracks: Partial<Record<Kind, { sessionId: string; trackName: string }>>;
}
interface Ringing {
  id: string;
  name: string;
  from: string;
  at: number;
  /** The 1:1 call this invitation replaces (the friend joins by itself). */
  move?: string;
}
interface Room {
  id: string;
  video: boolean;
  members: Map<string, Member>;
  ringing: Map<string, Ringing>;
}
const rooms = new Map<string, Room>();

const nameOf = async (id: string) =>
  (
    await queryOne<{ display_name: string }>(
      "SELECT display_name FROM users WHERE id = $1",
      [id],
    )
  )?.display_name ?? "؟";

function view(r: Room) {
  return {
    id: r.id,
    video: r.video,
    members: [...r.members.values()].map((m) => ({
      id: m.id,
      name: m.name,
      dev: m.dev,
      muted: m.muted,
      screen: m.screen,
      // The track name changes each time a camera is turned on again.
      audio: m.tracks.audio?.trackName ?? null,
      video: m.tracks.video?.trackName ?? null,
    })),
    ringing: [...r.ringing.values()].map((x) => ({ id: x.id, name: x.name })),
  };
}

function tellAll(r: Room) {
  const room = view(r);
  for (const id of r.members.keys())
    notify(id, { type: "group", ev: "room", room });
}

const stopRinging = (r: Room, id: string) => {
  if (!r.ringing.delete(id)) return;
  notify(id, { type: "group", ev: "stop", room: { id: r.id } });
  void notifyCallEnd(id, r.id).catch(() => undefined);
};

/** Ends a room nobody else can join any more. */
function settle(r: Room) {
  if (r.members.size > 1 || (r.members.size === 1 && r.ringing.size > 0)) {
    tellAll(r);
    return;
  }
  for (const id of [...r.ringing.keys()]) stopRinging(r, id);
  for (const id of r.members.keys())
    notify(id, { type: "group", ev: "end", room: { id: r.id } });
  rooms.delete(r.id);
}

function decline(r: Room, id: string) {
  if (!r.ringing.has(id)) return;
  stopRinging(r, id);
  settle(r);
}

function leave(r: Room, id: string) {
  if (r.members.delete(id)) settle(r);
}

setInterval(() => {
  const now = Date.now();
  for (const r of [...rooms.values()]) {
    let changed = false;
    for (const x of [...r.ringing.values()])
      if (now - x.at > RING_MS) {
        stopRinging(r, x.id);
        changed = true;
      }
    for (const m of [...r.members.values()])
      if (now - m.seen > GONE_MS) {
        r.members.delete(m.id);
        changed = true;
      }
    if (changed) settle(r);
  }
}, 5_000).unref();

const roomParam = z.object({ id: z.string().regex(/^[a-f0-9]{32}$/) });
const devSchema = z.string().regex(/^[A-Za-z0-9_-]{4,40}$/);
const sdpSchema = z.string().min(10).max(200_000);

function mine(params: unknown, me: string) {
  const r = rooms.get(parse(roomParam, params).id);
  const m = r?.members.get(me);
  if (!r || !m) throw new HttpError(404, "CALL_NOT_FOUND");
  m.seen = Date.now();
  return { r, m };
}

/** Rings friends of `me` into the room (each one's «المكالمات» privacy applies). */
async function invite(r: Room, me: string, ids: string[], move?: string) {
  const fresh = [...new Set(ids)].filter(
    (id) => id !== me && !r.members.has(id) && !r.ringing.has(id),
  );
  if (r.members.size + r.ringing.size + fresh.length > MAX_MEMBERS)
    throw new HttpError(409, "GROUP_CALL_FULL");
  const refused: string[] = [];
  for (const id of fresh) {
    if (!(await mayCall(me, id))) {
      refused.push(id);
      continue;
    }
    r.ringing.set(id, {
      id,
      name: await nameOf(id),
      from: me,
      at: Date.now(),
      move,
    });
    notify(id, {
      type: "group",
      ev: "ring",
      from: me,
      move,
      room: view(r),
    });
    if (!move)
      void notifyCall(me, id, {
        callId: r.id,
        video: r.video,
        group: true,
        decline: () => decline(r, id),
      }).catch(() => undefined);
  }
  return refused;
}

/** Start: from a 1:1 call (`move` = its id, `peer` = the friend in it) or directly. */
groupCallsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const me = req.user!.id;
    const b = parse(
      z.object({
        dev: devSchema,
        video: z.boolean(),
        invite: z.array(uuidSchema).max(MAX_MEMBERS - 1),
        peer: uuidSchema.optional(),
        move: z
          .string()
          .regex(/^[A-Za-z0-9_-]{8,64}$/)
          .optional(),
      }),
      req.body,
    );
    if (!sfu.sfuReady()) throw new HttpError(503, "GROUP_CALLS_OFF");
    if ((await usageThisMonth()).paused)
      throw new HttpError(503, "CALLS_PAUSED");
    for (const old of [...rooms.values()]) leave(old, me);
    const r: Room = {
      id: randomBytes(16).toString("hex"),
      video: b.video,
      members: new Map(),
      ringing: new Map(),
    };
    r.members.set(me, await newMember(me, b.dev));
    const refused =
      b.peer && b.move ? await invite(r, me, [b.peer], b.move) : [];
    refused.push(...(await invite(r, me, b.invite)));
    if (!r.ringing.size) throw new HttpError(403, "CALLS_PRIVACY");
    rooms.set(r.id, r);
    res.status(201).json({ room: view(r), refused });
  }),
);

async function newMember(id: string, dev: string): Promise<Member> {
  return {
    id,
    dev,
    name: await nameOf(id),
    muted: false,
    screen: false,
    seen: Date.now(),
    recv: null,
    tracks: {},
  };
}

/** Group calls ringing for me now (the app was opened from the notification). */
groupCallsRouter.get(
  "/pending",
  asyncHandler(async (req, res) => {
    const me = req.user!.id;
    const list = [...rooms.values()].flatMap((r) => {
      const x = r.ringing.get(me);
      return x ? [{ from: x.from, move: x.move, room: view(r) }] : [];
    });
    res.json({ calls: list });
  }),
);

groupCallsRouter.post(
  "/:id/invite",
  asyncHandler(async (req, res) => {
    const { r } = mine(req.params, req.user!.id);
    const { users } = parse(
      z.object({ users: z.array(uuidSchema).min(1).max(MAX_MEMBERS) }),
      req.body,
    );
    const refused = await invite(r, req.user!.id, users);
    tellAll(r);
    res.json({ refused });
  }),
);

/** Answer the ring (or come back after a dropped connection). */
groupCallsRouter.post(
  "/:id/join",
  asyncHandler(async (req, res) => {
    const me = req.user!.id;
    const r = rooms.get(parse(roomParam, req.params).id);
    const { dev } = parse(z.object({ dev: devSchema }), req.body);
    if (!r || !(r.ringing.has(me) || r.members.has(me)))
      throw new HttpError(404, "CALL_NOT_FOUND");
    r.members.set(me, await newMember(me, dev));
    // My other devices stop ringing.
    if (r.ringing.delete(me))
      void notifyCallEnd(me, r.id).catch(() => undefined);
    notify(me, { type: "group", ev: "answered", dev, room: { id: r.id } });
    tellAll(r);
    res.json({ room: view(r) });
  }),
);

groupCallsRouter.post(
  "/:id/decline",
  asyncHandler(async (req, res) => {
    const r = rooms.get(parse(roomParam, req.params).id);
    if (r) decline(r, req.user!.id);
    res.json({ ok: true });
  }),
);

/** My voice (once) or my camera (each time it is turned on). */
groupCallsRouter.post(
  "/:id/publish",
  asyncHandler(async (req, res) => {
    const { r, m } = mine(req.params, req.user!.id);
    const b = parse(
      z.object({
        kind: z.enum(["audio", "video"]),
        sdp: sdpSchema,
        mid: z.string().min(1).max(16),
      }),
      req.body,
    );
    const sessionId = await sfu.newSession();
    const trackName = `${b.kind}-${randomBytes(9).toString("hex")}`;
    const sdp = await sfu.publish(sessionId, b.sdp, b.mid, trackName);
    m.tracks[b.kind] = { sessionId, trackName };
    if (b.kind === "video") r.video = true;
    res.json({ sdp, track: trackName });
  }),
);

/** The phone is connected and sending: now the others may ask for the track. */
groupCallsRouter.post(
  "/:id/state",
  asyncHandler(async (req, res) => {
    const { r, m } = mine(req.params, req.user!.id);
    const b = parse(
      z.object({
        muted: z.boolean().optional(),
        camera: z.literal(false).optional(),
        screen: z.boolean().optional(),
      }),
      req.body,
    );
    const before = JSON.stringify(view(r));
    if (b.muted !== undefined) m.muted = b.muted;
    if (b.screen !== undefined) m.screen = b.screen;
    if (b.camera === false) {
      delete m.tracks.video;
      m.screen = false;
    }
    if (JSON.stringify(view(r)) !== before) tellAll(r);
    res.json({ room: view(r) });
  }),
);

groupCallsRouter.post(
  "/:id/live",
  asyncHandler(async (req, res) => {
    const { r } = mine(req.params, req.user!.id);
    tellAll(r);
    res.json({ ok: true });
  }),
);

groupCallsRouter.post(
  "/:id/pull",
  asyncHandler(async (req, res) => {
    const { r, m } = mine(req.params, req.user!.id);
    const { want, fresh } = parse(
      z.object({
        want: z
          .array(z.object({ track: z.string().max(60) }))
          .min(1)
          .max(MAX_MEMBERS * 2),
        /** A new receiving connection (first pull, or after a drop). */
        fresh: z.boolean(),
      }),
      req.body,
    );
    const known = new Map<string, { sessionId: string; trackName: string }>();
    for (const o of r.members.values())
      if (o.id !== m.id)
        for (const t of Object.values(o.tracks)) known.set(t.trackName, t);
    const tracks = want.flatMap((w) => known.get(w.track) ?? []);
    if (!tracks.length) return res.json({ sdp: null, tracks: [] });
    if (fresh || !m.recv) m.recv = await sfu.newSession();
    const out = await sfu.pull(m.recv, tracks);
    res.json({
      sdp: out.sdp,
      tracks: out.tracks.map((t) => ({
        track: t.trackName,
        mid: t.mid ?? null,
        error: t.errorCode ?? null,
      })),
    });
  }),
);

groupCallsRouter.post(
  "/:id/answer",
  asyncHandler(async (req, res) => {
    const { m } = mine(req.params, req.user!.id);
    const { sdp } = parse(z.object({ sdp: sdpSchema }), req.body);
    if (!m.recv) throw new HttpError(409, "NO_SESSION");
    await sfu.answer(m.recv, sdp);
    res.json({ ok: true });
  }),
);

groupCallsRouter.post(
  "/:id/leave",
  asyncHandler(async (req, res) => {
    const r = rooms.get(parse(roomParam, req.params).id);
    if (r) leave(r, req.user!.id);
    res.json({ ok: true });
  }),
);
