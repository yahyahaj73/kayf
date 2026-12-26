import { Router } from "express";
import { z } from "zod";
import { config } from "../../config";
import { query } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { parse } from "../../lib/validate";
import { HttpError } from "../../lib/http-error";
import { groupCallsRouter } from "./group.routes";
import { declineWith, ringingWith } from "./decline";
import { month, usageThisMonth } from "./usage";
import { mayCall } from "../account/privacy.routes";
import { notify } from "../chat/chat.realtime";
import { assertCanChat } from "../chat/chat.service";
import { insertMessage } from "../cloud/chats.service";
import { notifyCall, notifyCallEnd } from "../push/push.service";
import {
  requireAuth,
  requireOwner,
  requirePasswordSet,
} from "../../middleware/auth";

/**
 * Calls: the server only hands out ICE servers (STUN + short-lived Cloudflare
 * TURN credentials), counts relayed bytes, and passes offers / answers on:
 * relayed to every device of the friend; see group.routes.ts for group calls.
 */
export const callsRouter = Router();

const ringSecret = z.object({
  callId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  token: z.string().max(120),
});

/** The phone drew the ringing call while its app is closed (see decline.ts). */
callsRouter.post(
  "/ringing",
  asyncHandler(async (req, res) => {
    const b = parse(ringSecret, req.body);
    if (!ringingWith(b.callId, b.token))
      throw new HttpError(404, "CALL_NOT_FOUND");
    res.json({ ok: true });
  }),
);

/** «رفض» from the ringing notification / lock screen (see decline.ts). */
callsRouter.post(
  "/decline",
  asyncHandler(async (req, res) => {
    const b = parse(ringSecret, req.body);
    if (!declineWith(b.callId, b.token))
      throw new HttpError(404, "CALL_NOT_FOUND");
    res.json({ ok: true });
  }),
);

callsRouter.use(requireAuth, requirePasswordSet);
callsRouter.use("/group", groupCallsRouter);

const STUN = { urls: ["stun:stun.cloudflare.com:3478"] };
const TTL_SECONDS = 4 * 60 * 60;
/** One report can't add more than this (a 4-hour HD call is ~10 GB). */
const MAX_REPORT_BYTES = 20 * 1e9;

type Ice = { urls: string[]; username?: string; credential?: string };

async function turnServers(): Promise<Ice[]> {
  if (config.calls.testFake)
    return [
      {
        urls: ["turn:turn.test.invalid:3478?transport=udp"],
        username: "u",
        credential: "c",
      },
    ];
  const { turnKeyId, turnToken } = config.calls;
  if (!turnKeyId || !turnToken) return [];
  const r = await fetch(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(turnKeyId)}/credentials/generate-ice-servers`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${turnToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ttl: TTL_SECONDS }),
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!r.ok) throw new Error(`TURN credentials: HTTP ${r.status}`);
  const j = (await r.json()) as { iceServers?: Ice | Ice[] };
  const list = Array.isArray(j.iceServers)
    ? j.iceServers
    : j.iceServers
      ? [j.iceServers]
      : [];
  return list
    .map((s) => ({
      ...s,
      urls: (Array.isArray(s.urls) ? s.urls : [s.urls])
        // Browsers block port 53; STUN is added separately.
        .filter((u) => /^turns?:/.test(u) && !/:53(\?|$)/.test(u)),
    }))
    .filter((s) => s.urls.length > 0 && s.username && s.credential);
}

callsRouter.get(
  "/ice",
  asyncHandler(async (_req, res) => {
    const u = await usageThisMonth();
    // Stop at 950 GB: no calls until next month.
    if (u.paused) throw new HttpError(503, "CALLS_PAUSED");
    let turn: Ice[] = [];
    try {
      turn = await turnServers();
    } catch (e) {
      console.error((e as Error).message); // direct calls still work
    }
    res.set("Cache-Control", "no-store");
    res.json({ iceServers: [STUN, ...turn], ttl: TTL_SECONDS });
  }),
);

/**
 * The phones report what they used, and the sum stops everyone's calls at the
 * monthly limit. So one account can only add what it could really have used:
 * a full allowance, refilled at the speed of a big video call.
 */
const ALLOWANCE = MAX_REPORT_BYTES;
const REFILL_PER_MS = 10e9 / 3_600_000; // 10 GB an hour
const allowance = new Map<string, { left: number; at: number }>();
function plausible(userId: string, bytes: number) {
  const now = Date.now();
  const a = allowance.get(userId) ?? { left: ALLOWANCE, at: now };
  const left = Math.min(ALLOWANCE, a.left + (now - a.at) * REFILL_PER_MS);
  const counted = Math.round(Math.min(bytes, left));
  allowance.set(userId, { left: left - counted, at: now });
  return counted;
}

/** After a call: how many bytes went through TURN (0 when the call was direct). */
callsRouter.post(
  "/usage",
  asyncHandler(async (req, res) => {
    const { bytes } = parse(
      z.object({ bytes: z.number().int().min(0).max(MAX_REPORT_BYTES) }),
      req.body,
    );
    const counted = plausible(req.user!.id, bytes);
    await query(
      `INSERT INTO turn_usage (month, bytes, calls) VALUES ($1, $2, 1)
       ON CONFLICT (month) DO UPDATE SET bytes = turn_usage.bytes + $2, calls = turn_usage.calls + 1`,
      [month(), counted],
    );
    res.json({ ok: true });
  }),
);

/** لوحة التحكم: this month's TURN usage. */
export const adminCallsRouter = Router();
adminCallsRouter.use(requireAuth, requirePasswordSet, requireOwner);
adminCallsRouter.get(
  "/usage",
  asyncHandler(async (_req, res) => res.json(await usageThisMonth())),
);

// ---------- signalling (cloud chats): relayed to every device of the account ----------

interface Pending {
  from: string;
  to: string;
  video: boolean;
  sdp: string;
  at: number;
  answered: boolean;
  /** One of the friend's phones rings. */
  rings?: boolean;
}
/** Offers still ringing (a phone opened from the push fetches them). */
const pending = new Map<string, Pending>();
const RING_MS = 50_000;
setInterval(() => {
  for (const [id, p] of pending)
    if (Date.now() - p.at > 5 * 60_000) pending.delete(id);
}, 60_000).unref();

/** Declined from the notification: the caller hears it, my other devices stop. */
function declined(callId: string) {
  const p = pending.get(callId);
  if (!p || p.answered) return;
  p.answered = true;
  const data = { callId, op: "reject", dev: "push", at: Date.now() };
  notify(p.to, {
    type: "call",
    from: p.from,
    data: { ...data, elsewhere: true },
  });
  notify(p.from, { type: "call", from: p.to, data });
  void notifyCallEnd(p.to, callId).catch(() => undefined);
}

/** Rings on a phone whose app is closed: the caller sees «يرن…». */
function rings(callId: string) {
  const p = pending.get(callId);
  if (!p || p.answered) return;
  p.rings = true;
  notify(p.from, {
    type: "call",
    from: p.to,
    data: { callId, op: "ringing", dev: "push", at: Date.now() },
  });
}

callsRouter.post(
  "/signal",
  asyncHandler(async (req, res) => {
    const me = req.user!.id;
    const b = parse(
      z.object({
        to: z.string().uuid(),
        callId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
        op: z.enum([
          "offer",
          "answer",
          "ringing",
          "reject",
          "busy",
          "hangup",
          "cam",
          "mute",
        ]),
        sdp: z.string().max(60_000).optional(),
        video: z.boolean().optional(),
        /** `cam`: the picture is a shared screen. */
        screen: z.boolean().optional(),
        /** `mute`: my microphone is off (the friend sees 🔇 next to my name). */
        muted: z.boolean().optional(),
        /** Which of my devices sent it (my other devices stop ringing). */
        dev: z.string().regex(/^[A-Za-z0-9_-]{4,40}$/),
      }),
      req.body,
    );
    const data = {
      callId: b.callId,
      op: b.op,
      sdp: b.sdp,
      video: b.video,
      screen: b.screen,
      muted: b.muted,
      dev: b.dev,
      at: Date.now(),
    };
    if (b.op === "offer") {
      if (!b.sdp) throw new HttpError(400, "SDP_REQUIRED");
      await assertCanChat(me, b.to);
      // «المكالمات»: friends, or only the friends the callee picked.
      if (!(await mayCall(me, b.to))) throw new HttpError(403, "CALLS_PRIVACY");
      // One ringing call per person (each offer is big: they must not pile up).
      for (const [id, old] of pending)
        if (old.from === me && id !== b.callId) pending.delete(id);
      pending.set(b.callId, {
        from: me,
        to: b.to,
        video: !!b.video,
        sdp: b.sdp,
        at: Date.now(),
        answered: false,
      });
      notify(b.to, { type: "call", from: me, data });
      void notifyCall(me, b.to, {
        callId: b.callId,
        video: !!b.video,
        decline: () => declined(b.callId),
        ringing: () => rings(b.callId),
      }).catch(() => undefined);
      return res.json({ ok: true });
    }
    const p = pending.get(b.callId);
    if (p) {
      if (
        (p.from !== me && p.to !== me) ||
        (p.from === me ? p.to : p.from) !== b.to
      )
        throw new HttpError(404, "CALL_NOT_FOUND");
      if (b.op === "ringing" && p.to === me) p.rings = true;
      // «busy» after a phone of theirs already rings: builds up to 1001 answer
      // so when the same call reaches them twice. The call goes on.
      if (b.op === "busy" && p.rings) return res.json({ ok: true });
      // Stop the ringing on phones where the app is closed.
      if (
        ["answer", "reject", "busy", "hangup"].includes(b.op) &&
        !p.answered
      ) {
        p.answered = true;
        void notifyCallEnd(p.to, b.callId).catch(() => undefined);
      }
    } else {
      // A long call (the ringing entry is gone) or the server restarted: the
      // hang-up / camera signals of friends still go through.
      await assertCanChat(me, b.to);
    }
    if (b.op === "hangup") pending.delete(b.callId);
    notify(b.to, { type: "call", from: me, data });
    // My other devices: stop ringing / show that the call moved.
    notify(me, {
      type: "call",
      from: b.to,
      data: { ...data, elsewhere: true },
    });
    res.json({ ok: true });
  }),
);

/** Calls ringing for me right now (an app opened from «📞 مكالمة من …»). */
callsRouter.get(
  "/pending",
  asyncHandler(async (req, res) => {
    const me = req.user!.id;
    const list = [...pending.entries()]
      .filter(
        ([, p]) => p.to === me && !p.answered && Date.now() - p.at < RING_MS,
      )
      .map(([callId, p]) => ({
        callId,
        from: p.from,
        video: p.video,
        sdp: p.sdp,
        at: p.at,
      }));
    res.json({ calls: list });
  }),
);

/** The caller writes the call line in the chat («📞 مكالمة صوتية · 3:12», «مكالمة فائتة»…). */
callsRouter.post(
  "/log",
  asyncHandler(async (req, res) => {
    const b = parse(
      z.object({
        peer: z.string().uuid(),
        callId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
        video: z.boolean(),
        outcome: z.enum([
          "done",
          "missed",
          "rejected",
          "busy",
          "cancelled",
          "failed",
        ]),
        dur: z
          .number()
          .int()
          .min(0)
          .max(24 * 3600)
          .optional(),
      }),
      req.body,
    );
    await assertCanChat(req.user!.id, b.peer);
    const message = await insertMessage(req.user!.id, b.peer, {
      clientId: `call-${b.callId}`.slice(0, 64),
      kind: "call",
      body: {
        call: {
          video: b.video,
          outcome: b.outcome,
          ...(b.outcome === "done" ? { dur: b.dur ?? 0 } : {}),
        },
      },
    });
    res.json({ message });
  }),
);
