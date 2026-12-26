import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler";
import {
  displayNameSchema,
  lastNameSchema,
  nameSchema,
  parse,
  passwordSchema,
  publicUsernameSchema,
  usernameSchema,
} from "../../lib/validate";
import { clientInfo } from "../../lib/client-info";
import { requireAuth } from "../../middleware/auth";
import { authLimiter } from "../../middleware/rate-limit";
import * as auth from "./auth.service";

export const authRouter = Router();

authRouter.post(
  "/register",
  authLimiter,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.union([
        // Current app: username + first / last name. (Build 21-23 apps still send
        // a loginName: accepted and ignored.)
        z.object({
          loginName: z.string().max(64).optional(),
          username: publicUsernameSchema,
          firstName: nameSchema,
          lastName: lastNameSchema.optional(),
          password: passwordSchema,
        }),
        // Older apps: a username and one display name.
        z
          .object({
            username: usernameSchema,
            displayName: displayNameSchema,
            password: passwordSchema,
          })
          .transform((b) => ({
            username: b.username,
            firstName: b.displayName,
            password: b.password,
          })),
      ]),
      req.body,
    );
    res.status(201).json(await auth.register(body, clientInfo(req)));
  }),
);

authRouter.post(
  "/login",
  authLimiter,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        username: z.string().trim().min(1).max(32),
        password: z.string().min(1).max(128),
        deviceName: z.string().max(64).optional(),
        secondPassword: z.string().min(1).max(128).optional(),
      }),
      req.body,
    );
    res.json(
      await auth.login(
        body.username,
        body.password,
        clientInfo(req, body.deviceName),
        body.secondPassword,
      ),
    );
  }),
);

authRouter.post(
  "/refresh",
  authLimiter,
  asyncHandler(async (req, res) => {
    const { refreshToken } = parse(
      z.object({ refreshToken: z.string().min(20).max(200) }),
      req.body,
    );
    res.json(await auth.refresh(refreshToken, clientInfo(req)));
  }),
);

authRouter.post(
  "/logout",
  asyncHandler(async (req, res) => {
    const { refreshToken } = parse(
      z.object({ refreshToken: z.string().min(20).max(200) }),
      req.body,
    );
    await auth.logout(refreshToken);
    res.status(204).end();
  }),
);

// The two routes below are allowed even while a temporary password is active.
authRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ user: await auth.getSelf(req.user!.id) });
  }),
);

authRouter.post(
  "/change-password",
  authLimiter,
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        currentPassword: z.string().min(1).max(128),
        newPassword: passwordSchema,
      }),
      req.body,
    );
    res.json(
      await auth.changePassword(
        req.user!.id,
        body.currentPassword,
        body.newPassword,
        clientInfo(req),
        req.user!.sessionId,
      ),
    );
  }),
);
