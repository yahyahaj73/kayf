import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler";
import { parse, uuidSchema } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import * as presence from "./presence.service";

export const presenceRouter = Router();
presenceRouter.use(requireAuth, requirePasswordSet);

/** GET /api/presence?ids=a,b — friends only, filtered by their privacy. */
presenceRouter.get(
  "/presence",
  asyncHandler(async (req, res) => {
    const { ids } = parse(z.object({ ids: z.string().max(2000) }), req.query);
    const list = parse(
      z.array(uuidSchema).max(50),
      ids.split(",").filter(Boolean),
    );
    res.json(await presence.presenceOf(req.user!.id, list));
  }),
);

presenceRouter.get(
  "/privacy",
  asyncHandler(async (req, res) => {
    res.json(await presence.getPrivacy(req.user!.id));
  }),
);

presenceRouter.put(
  "/privacy/last-seen",
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        mode: z.enum(["friends", "nobody"]),
        always: z.array(uuidSchema).max(500).default([]),
        never: z.array(uuidSchema).max(500).default([]),
      }),
      req.body,
    );
    res.json(
      await presence.setLastSeenPrivacy(
        req.user!.id,
        body.mode,
        body.always,
        body.never,
      ),
    );
  }),
);
