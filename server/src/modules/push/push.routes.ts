import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler";
import { parse, uuidSchema } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import * as push from "./push.service";

export const pushRouter = Router();
pushRouter.use(requireAuth, requirePasswordSet);

const b64url = z
  .string()
  .regex(/^[A-Za-z0-9_-]+=*$/)
  .max(200);

pushRouter.get("/config", (_req, res) => {
  res.json(push.pushConfig());
});

/** This device's push address (FCM token or a Web Push subscription). */
pushRouter.put(
  "/subscription",
  asyncHandler(async (req, res) => {
    // My other account on the same phone (it keeps getting its own notifications).
    const { other } = parse(
      z.object({ other: uuidSchema.optional() }),
      req.body,
    );
    const body = parse(
      z.discriminatedUnion("kind", [
        z.object({
          kind: z.literal("fcm"),
          token: z.string().regex(/^[\w:.-]{20,4096}$/),
          /** This build shows incoming calls itself. */
          nativeCalls: z.boolean().optional(),
        }),
        z.object({
          kind: z.literal("webpush"),
          // Only the browser vendors' push services, so the server can't be made to call arbitrary URLs.
          endpoint: z
            .string()
            .max(2048)
            .regex(
              /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\//,
            ),
          p256dh: b64url,
          auth: b64url,
        }),
      ]),
      req.body,
    );
    await push.register(req.user!.id, req.user!.sessionId, body, other);
    res.status(204).end();
  }),
);

pushRouter.delete(
  "/subscription",
  asyncHandler(async (req, res) => {
    await push.unregister(req.user!.id, req.user!.sessionId);
    res.status(204).end();
  }),
);
