import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler";
import { parse, usernameSchema, uuidSchema } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import {
  friendRequestLimiter,
  searchLimiter,
} from "../../middleware/rate-limit";
import { notifyFriendEvent } from "../push/push.service";
import * as social from "./social.service";

export const socialRouter = Router();
socialRouter.use(requireAuth, requirePasswordSet);

// ---- Search (exact username only) ----
socialRouter.get(
  "/users/search",
  searchLimiter,
  asyncHandler(async (req, res) => {
    const { username } = parse(
      z.object({ username: usernameSchema }),
      req.query,
    );
    res.json({ user: await social.searchExact(req.user!.id, username) });
  }),
);

// ---- Friend requests ----
socialRouter.get(
  "/friends/requests",
  asyncHandler(async (req, res) => {
    res.json(await social.listRequests(req.user!.id));
  }),
);

socialRouter.post(
  "/friends/requests",
  friendRequestLimiter,
  asyncHandler(async (req, res) => {
    const { userId } = parse(z.object({ userId: uuidSchema }), req.body);
    const { event, ...result } = await social.sendRequest(req.user!.id, userId);
    if (event)
      void notifyFriendEvent(event.kind, req.user!.id, event.to).catch(
        () => undefined,
      );
    res.json(result);
  }),
);

const requestParam = z.object({ id: uuidSchema });

socialRouter.post(
  "/friends/requests/:id/accept",
  asyncHandler(async (req, res) => {
    const { id } = parse(requestParam, req.params);
    const { event, ...result } = await social.respond(req.user!.id, id, true);
    if (event)
      void notifyFriendEvent(event.kind, req.user!.id, event.to).catch(
        () => undefined,
      );
    res.json(result);
  }),
);

socialRouter.post(
  "/friends/requests/:id/decline",
  asyncHandler(async (req, res) => {
    const { id } = parse(requestParam, req.params);
    res.json(await social.respond(req.user!.id, id, false));
  }),
);

socialRouter.delete(
  "/friends/requests/:id",
  asyncHandler(async (req, res) => {
    const { id } = parse(requestParam, req.params);
    await social.cancelRequest(req.user!.id, id);
    res.status(204).end();
  }),
);

// ---- Friends ----
socialRouter.get(
  "/friends",
  asyncHandler(async (req, res) => {
    const [friends, deleted] = await Promise.all([
      social.listFriends(req.user!.id),
      social.listDeletedFriends(req.user!.id),
    ]);
    // `deleted`: friends who deleted their account (old chats stay on the phone).
    res.json({ friends, deleted });
  }),
);

const userParam = z.object({ userId: uuidSchema });

socialRouter.delete(
  "/friends/:userId",
  asyncHandler(async (req, res) => {
    const { userId } = parse(userParam, req.params);
    await social.unfriend(req.user!.id, userId);
    res.status(204).end();
  }),
);

socialRouter.put(
  "/friends/:userId/name",
  asyncHandler(async (req, res) => {
    const { userId } = parse(userParam, req.params);
    const { name } = parse(
      z.object({ name: z.string().trim().max(64).nullable() }),
      req.body,
    );
    await social.setFriendName(req.user!.id, userId, name || null);
    res.status(204).end();
  }),
);

// «كتم»: ساعة · 8 ساعات · يومين · دائماً, or off.
const MUTE_MS = {
  "1h": 3_600_000,
  "8h": 8 * 3_600_000,
  "2d": 48 * 3_600_000,
} as const;
socialRouter.put(
  "/friends/:userId/mute",
  asyncHandler(async (req, res) => {
    const { userId } = parse(userParam, req.params);
    const { mute } = parse(
      z.object({ mute: z.enum(["1h", "8h", "2d", "always", "off"]) }),
      req.body,
    );
    const until =
      mute === "off" || mute === "always"
        ? null
        : new Date(Date.now() + MUTE_MS[mute]);
    const mutedUntil = await social.setMute(
      req.user!.id,
      userId,
      mute === "off" ? undefined : until,
    );
    res.json({ mutedUntil });
  }),
);

// ---- Blocks ----
socialRouter.get(
  "/blocks",
  asyncHandler(async (req, res) => {
    res.json({ users: await social.listBlocked(req.user!.id) });
  }),
);

socialRouter.post(
  "/blocks",
  asyncHandler(async (req, res) => {
    const { userId } = parse(userParam, req.body);
    await social.block(req.user!.id, userId);
    res.status(204).end();
  }),
);

socialRouter.delete(
  "/blocks/:userId",
  asyncHandler(async (req, res) => {
    const { userId } = parse(userParam, req.params);
    await social.unblock(req.user!.id, userId);
    res.status(204).end();
  }),
);
