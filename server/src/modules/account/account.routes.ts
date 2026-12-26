import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler";
import {
  bioSchema,
  lastNameSchema,
  nameSchema,
  parse,
  publicUsernameSchema,
} from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import {
  authLimiter,
  passwordCheckLimiter,
  searchLimiter,
} from "../../middleware/rate-limit";
import { closeUserSockets, notify } from "../chat/chat.realtime";
import * as account from "./account.service";

export const accountRouter = Router();
accountRouter.use(requireAuth, requirePasswordSet);

accountRouter.put(
  "/profile",
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        firstName: nameSchema,
        lastName: lastNameSchema.default(""),
        bio: bioSchema.default(""),
      }),
      req.body,
    );
    res.json({ user: await account.updateProfile(req.user!.id, body) });
  }),
);

accountRouter.get(
  "/username-status",
  searchLimiter,
  asyncHandler(async (req, res) => {
    const { u } = parse(z.object({ u: z.string().trim().max(64) }), req.query);
    const valid = publicUsernameSchema.safeParse(u).success;
    res.json({
      status: valid ? await account.usernameStatus(req.user!.id, u) : "invalid",
    });
  }),
);

accountRouter.put(
  "/username",
  searchLimiter, // «taken» tells who uses the app: same limit as the search
  asyncHandler(async (req, res) => {
    const { username } = parse(
      z.object({ username: publicUsernameSchema }),
      req.body,
    );
    res.json({ user: await account.changeUsername(req.user!.id, username) });
  }),
);

accountRouter.post(
  "/check-password",
  passwordCheckLimiter,
  asyncHandler(async (req, res) => {
    const { password } = parse(
      z.object({ password: z.string().min(1).max(128) }),
      req.body,
    );
    res.json({ right: await account.isMyPassword(req.user!.id, password) });
  }),
);

accountRouter.delete(
  "/",
  authLimiter,
  asyncHandler(async (req, res) => {
    const { password } = parse(
      z.object({ password: z.string().min(1).max(128) }),
      req.body,
    );
    const friends = await account.deleteAccount(req.user!.id, password);
    // Their apps reload friends and show «الحساب محذوف» in the old chat.
    closeUserSockets(req.user!.id);
    for (const id of friends) notify(id, { type: "friends" });
    res.status(204).end();
  }),
);
