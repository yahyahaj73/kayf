import { Router } from "express";
import { z } from "zod";
import { query, queryOne, transaction } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { badRequest, forbidden } from "../../lib/http-error";
import { hashPassword, verifyPassword } from "../../lib/password";
import { parse, uuidSchema } from "../../lib/validate";
import {
  requireAuth,
  requireOwner,
  requirePasswordSet,
} from "../../middleware/auth";
import { authLimiter } from "../../middleware/rate-limit";
import { areFriends } from "../social/social.service";

/**
 * «الخصوصية والأمان» (like Telegram): photo / cover, calls, forwarded messages,
 * the default timer for new chats, and the optional two-step password.
 */
export const privacyRouter = Router();
privacyRouter.use(requireAuth, requirePasswordSet);

const TIMERS = [
  3600000, 86400000, 604800000, 2592000000, 15552000000, 31536000000,
] as const;

async function allowList(me: string, what: "calls" | "photo") {
  return (
    await query<{ friend_id: string }>(
      "SELECT friend_id FROM privacy_allow WHERE user_id = $1 AND what = $2",
      [me, what],
    )
  ).map((r) => r.friend_id);
}

privacyRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const me = req.user!.id;
    const u = await queryOne<{
      photo_visibility: string;
      calls_privacy: string;
      forward_privacy: string;
      default_timer_ms: string | null;
      second_password_hash: string | null;
      second_password_hint: string | null;
    }>(
      "SELECT photo_visibility, calls_privacy, forward_privacy, default_timer_ms, second_password_hash, second_password_hint FROM users WHERE id = $1",
      [me],
    );
    res.json({
      photo: {
        visibility: u!.photo_visibility,
        allow: await allowList(me, "photo"),
      },
      calls: { mode: u!.calls_privacy, allow: await allowList(me, "calls") },
      forwards: u!.forward_privacy,
      defaultTimer: u!.default_timer_ms ? Number(u!.default_timer_ms) : null,
      twoStep: {
        enabled: !!u!.second_password_hash,
        hint: u!.second_password_hint ?? "",
      },
    });
  }),
);

privacyRouter.put(
  "/",
  asyncHandler(async (req, res) => {
    const me = req.user!.id;
    const b = parse(
      z.object({
        photo: z.enum(["everyone", "friends", "nobody", "selected"]).optional(),
        photoAllow: z.array(uuidSchema).max(1000).optional(),
        calls: z.enum(["friends", "selected"]).optional(),
        callsAllow: z.array(uuidSchema).max(1000).optional(),
        forwards: z.enum(["none", "name", "link"]).optional(),
        defaultTimer: z
          .union([
            z.null(),
            z.number().refine((n) => (TIMERS as readonly number[]).includes(n)),
          ])
          .optional(),
      }),
      req.body,
    );
    await transaction(async (db) => {
      if (b.photo)
        await db.query("UPDATE users SET photo_visibility = $2 WHERE id = $1", [
          me,
          b.photo,
        ]);
      if (b.calls)
        await db.query("UPDATE users SET calls_privacy = $2 WHERE id = $1", [
          me,
          b.calls,
        ]);
      if (b.forwards)
        await db.query("UPDATE users SET forward_privacy = $2 WHERE id = $1", [
          me,
          b.forwards,
        ]);
      if (b.defaultTimer !== undefined)
        await db.query("UPDATE users SET default_timer_ms = $2 WHERE id = $1", [
          me,
          b.defaultTimer,
        ]);
      for (const [what, list] of [
        ["photo", b.photoAllow],
        ["calls", b.callsAllow],
      ] as const) {
        if (!list) continue;
        await db.query(
          "DELETE FROM privacy_allow WHERE user_id = $1 AND what = $2",
          [me, what],
        );
        for (const id of new Set(list))
          await db.query(
            "INSERT INTO privacy_allow (user_id, what, friend_id) VALUES ($1, $2, $3)",
            [me, what, id],
          );
      }
    });
    res.json({ ok: true });
  }),
);

/** «التحقق بخطوتين»: turn on / change (needs the account password). */
privacyRouter.put(
  "/two-step",
  authLimiter,
  asyncHandler(async (req, res) => {
    const b = parse(
      z.object({
        password: z.string().min(1).max(128),
        secondPassword: z.string().min(6).max(128),
        hint: z.string().trim().max(60).optional(),
      }),
      req.body,
    );
    const u = await queryOne<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = $1",
      [req.user!.id],
    );
    if (!u || !(await verifyPassword(u.password_hash, b.password)))
      throw forbidden("WRONG_PASSWORD");
    if (b.secondPassword === b.password) throw badRequest("SAME_AS_PASSWORD");
    await query(
      "UPDATE users SET second_password_hash = $2, second_password_hint = $3 WHERE id = $1",
      [req.user!.id, await hashPassword(b.secondPassword), b.hint || null],
    );
    res.json({ ok: true });
  }),
);

/** Turn it off (needs the second password). */
privacyRouter.delete(
  "/two-step",
  authLimiter,
  asyncHandler(async (req, res) => {
    const { secondPassword } = parse(
      z.object({ secondPassword: z.string().min(1).max(128) }),
      req.body,
    );
    const u = await queryOne<{ second_password_hash: string | null }>(
      "SELECT second_password_hash FROM users WHERE id = $1",
      [req.user!.id],
    );
    if (!u?.second_password_hash) return res.json({ ok: true });
    if (!(await verifyPassword(u.second_password_hash, secondPassword)))
      throw forbidden("WRONG_SECOND_PASSWORD");
    await query(
      "UPDATE users SET second_password_hash = NULL, second_password_hint = NULL WHERE id = $1",
      [req.user!.id],
    );
    res.json({ ok: true });
  }),
);

/** May `caller` ring `callee`? Friends, and «أشخاص أختارهم» when set. */
export async function mayCall(caller: string, callee: string) {
  if (!(await areFriends(caller, callee))) return false;
  const u = await queryOne<{ calls_privacy: string }>(
    "SELECT calls_privacy FROM users WHERE id = $1",
    [callee],
  );
  if (u?.calls_privacy !== "selected") return true;
  return !!(await queryOne(
    "SELECT 1 FROM privacy_allow WHERE user_id = $1 AND what = 'calls' AND friend_id = $2",
    [callee, caller],
  ));
}

/** «مؤقت المحادثة» for a chat that starts now: the starter's default. */
export async function defaultTimer(userId: string) {
  const u = await queryOne<{ default_timer_ms: string | null }>(
    "SELECT default_timer_ms FROM users WHERE id = $1",
    [userId],
  );
  return u?.default_timer_ms ? Number(u.default_timer_ms) : null;
}

/** لوحة التحكم: the owner sets a replacement two-step password for a member who forgot it. */
export const adminTwoStepRouter = Router();
adminTwoStepRouter.use(requireAuth, requirePasswordSet, requireOwner);
adminTwoStepRouter.post(
  "/:id/two-step",
  asyncHandler(async (req, res) => {
    const { id } = parse(z.object({ id: uuidSchema }), req.params);
    const { secondPassword } = parse(
      z.object({ secondPassword: z.string().min(6).max(128) }),
      req.body,
    );
    const r = await query(
      "UPDATE users SET second_password_hash = $2, second_password_hint = NULL WHERE id = $1 AND role = 'member' RETURNING id",
      [id, await hashPassword(secondPassword)],
    );
    if (r.length === 0) throw badRequest("USER_NOT_FOUND");
    res.json({ ok: true });
  }),
);
