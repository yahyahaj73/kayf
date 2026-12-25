import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler";
import { parse, passwordSchema, uuidSchema } from "../../lib/validate";
import {
  requireAuth,
  requireOwner,
  requirePasswordSet,
} from "../../middleware/auth";
import { findRef } from "./refs";
import * as admin from "./admin.service";

/** Owner-only control panel. Every route checks the owner role. */
export const adminRouter = Router();
adminRouter.use(requireAuth, requirePasswordSet, requireOwner);

adminRouter.get(
  "/stats",
  asyncHandler(async (_req, res) => {
    res.json(await admin.stats());
  }),
);

adminRouter.get(
  "/users",
  asyncHandler(async (req, res) => {
    const { status } = parse(
      z.object({
        status: z
          .enum(["pending", "active", "rejected", "suspended"])
          .optional(),
      }),
      req.query,
    );
    res.json({ users: await admin.listUsers(status) });
  }),
);

/** Whose number this is (deleted accounts too). */
adminRouter.get(
  "/refs/:ref",
  asyncHandler(async (req, res) => {
    const { ref } = parse(
      z.object({ ref: z.coerce.number().int().min(1).max(99_999_999) }),
      req.params,
    );
    res.json({ found: await findRef(ref) });
  }),
);

const idParam = z.object({ id: uuidSchema });

const action = (fn: (ownerId: string, userId: string) => Promise<unknown>) =>
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    res.json({ user: await fn(req.user!.id, id) });
  });

adminRouter.post("/users/:id/approve", action(admin.approve));
adminRouter.post("/users/:id/reject", action(admin.reject));
adminRouter.post("/users/:id/suspend", action(admin.suspend));
adminRouter.post("/users/:id/unsuspend", action(admin.unsuspend));

adminRouter.post(
  "/users/:id/temp-password",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    // The owner may type the temporary password himself; otherwise a random one.
    const { password } = parse(
      z.object({ password: passwordSchema.optional() }),
      req.body ?? {},
    );
    // Never cache a response that contains a password.
    res.setHeader("Cache-Control", "no-store");
    res.json(await admin.issueTempPassword(req.user!.id, id, password));
  }),
);

adminRouter.delete(
  "/users/:id",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    await admin.remove(req.user!.id, id);
    res.status(204).end();
  }),
);
