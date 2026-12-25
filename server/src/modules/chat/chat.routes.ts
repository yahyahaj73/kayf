import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler";
import { parse, uuidSchema } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import { sendLimiter } from "../../middleware/rate-limit";
import * as chat from "./chat.service";

export const chatRouter = Router();
chatRouter.use(requireAuth, requirePasswordSet);

const base64 = z.string().regex(/^[A-Za-z0-9+/=_-]+$/);
const key = base64.max(100);
const signedKey = z.object({
  id: base64.max(40),
  key,
  signature: base64.max(120),
});

/**
 * One phone per account (for now). Apps send the device they registered as
 * `X-Chat-Device`; a phone that is no longer the account's chat phone must not
 * read (and delete) or send the other phone's messages → 409 NOT_THIS_DEVICE.
 * Older apps don't send it and keep working as before.
 */
const thisDevice = asyncHandler(async (req, _res, next) => {
  const sent = req.get("X-Chat-Device");
  if (sent && /^[0-9a-f-]{36}$/i.test(sent))
    await chat.assertCurrentDevice(req.user!.id, sent);
  next();
});
chatRouter.use(["/inbox", "/messages", "/keys/count"], thisDevice);

chatRouter.put(
  "/device",
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        identityKey: key,
        signingKey: key,
        identitySignature: base64.max(120),
        fallbackKey: signedKey,
        oneTimeKeys: z.array(signedKey).max(100),
        // Move the chats from the account's other phone to this one.
        takeover: z.boolean().optional(),
      }),
      req.body,
    );
    res.json(await chat.registerDevice(req.user!.id, body));
  }),
);

chatRouter.post(
  "/keys",
  asyncHandler(async (req, res) => {
    const { deviceId, oneTimeKeys } = parse(
      z.object({
        deviceId: uuidSchema,
        oneTimeKeys: z.array(signedKey).min(1).max(100),
      }),
      req.body,
    );
    res.json(await chat.addOneTimeKeys(req.user!.id, deviceId, oneTimeKeys));
  }),
);

chatRouter.get(
  "/keys/count",
  asyncHandler(async (req, res) => {
    res.json(await chat.keyCount(req.user!.id));
  }),
);

chatRouter.post(
  "/keys/claim",
  asyncHandler(async (req, res) => {
    const { userId } = parse(z.object({ userId: uuidSchema }), req.body);
    res.json(await chat.claimKeys(req.user!.id, userId));
  }),
);

chatRouter.get(
  "/devices/:userId",
  asyncHandler(async (req, res) => {
    const { userId } = parse(z.object({ userId: uuidSchema }), req.params);
    res.json(await chat.friendDevice(req.user!.id, userId));
  }),
);

chatRouter.post(
  "/messages",
  sendLimiter,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        to: uuidSchema,
        deviceId: uuidSchema,
        clientId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
        kind: z.union([z.literal(0), z.literal(1)]),
        body: base64.max(96 * 1024), // text batch: ~64 KB of plaintext
        // Set for real messages (text, attachments), not for receipts or deletes.
        // "call": a call offer → a ringing «مكالمة من …» notification.
        notify: z.union([z.boolean(), z.literal("call")]).optional(),
      }),
      req.body,
    );
    res.json(await chat.send(req.user!.id, body));
  }),
);

chatRouter.get(
  "/inbox",
  asyncHandler(async (req, res) => {
    res.json(await chat.inbox(req.user!.id));
  }),
);

chatRouter.post(
  "/inbox/ack",
  asyncHandler(async (req, res) => {
    const { ids } = parse(
      z.object({ ids: z.array(uuidSchema).max(200) }),
      req.body,
    );
    res.json(await chat.ack(req.user!.id, ids));
  }),
);

chatRouter.get(
  "/receipts",
  asyncHandler(async (req, res) => {
    res.json(await chat.receipts(req.user!.id));
  }),
);

chatRouter.post(
  "/receipts/ack",
  asyncHandler(async (req, res) => {
    const { upTo } = parse(
      z.object({ upTo: z.number().int().nonnegative() }),
      req.body,
    );
    await chat.ackReceipts(req.user!.id, upTo);
    res.json({ ok: true });
  }),
);

chatRouter.post(
  "/typing",
  asyncHandler(async (req, res) => {
    const { to } = parse(z.object({ to: uuidSchema }), req.body);
    await chat.typing(req.user!.id, to);
    res.json({ ok: true });
  }),
);
