import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler";
import { parse, uuidSchema } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import { sendLimiter } from "../../middleware/rate-limit";
import { extras } from "./extras";
import * as c from "./chats.service";

/** Cloud chats API (`/api/c`). Every device of an account sees the same chats. */
export const cloudChatsRouter = Router();
cloudChatsRouter.use(requireAuth, requirePasswordSet);

const peerParam = z.object({ peer: uuidSchema });
const clientId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
const fileRef = z.object({
  id: uuidSchema,
  kind: z.enum(["image", "video", "voice", "videonote", "file"]),
  name: z.string().max(200),
  mime: z.string().max(100),
  size: z.number().int().min(0),
  width: z.number().int().positive().max(20000).optional(),
  height: z.number().int().positive().max(20000).optional(),
  duration: z
    .number()
    .min(0)
    .max(24 * 3600)
    .optional(),
  once: z.boolean().optional(),
  gallery: z.boolean().optional(),
  ...extras,
});

cloudChatsRouter.get(
  "/chats",
  asyncHandler(async (req, res) =>
    res.json({ chats: await c.listChats(req.user!.id) }),
  ),
);

cloudChatsRouter.get(
  "/chats/:peer/messages",
  asyncHandler(async (req, res) => {
    const { peer } = parse(peerParam, req.params);
    const q = parse(
      z.object({
        before: z.coerce.number().int().positive().optional(),
        after: z.coerce.number().int().positive().optional(),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      }),
      req.query,
    );
    res.json({
      ...(await c.listMessages(req.user!.id, peer, q)),
      settings: await c.chatSettings(req.user!.id, peer),
    });
  }),
);

cloudChatsRouter.post(
  "/chats/:peer/messages",
  sendLimiter,
  asyncHandler(async (req, res) => {
    const { peer } = parse(peerParam, req.params);
    const body = parse(
      z.object({
        clientId,
        text: z.string().min(1).max(8000).optional(),
        file: fileRef.optional(),
        storyReply: z.boolean().optional(),
        /** Forwarding: the message being forwarded (the server adds the sender as their privacy allows). */
        forwardOf: uuidSchema.optional(),
      }),
      req.body,
    );
    res
      .status(201)
      .json({ message: await c.sendMessage(req.user!.id, peer, body) });
  }),
);

cloudChatsRouter.post(
  "/chats/:peer/read",
  asyncHandler(async (req, res) => {
    const { peer } = parse(peerParam, req.params);
    const { upTo } = parse(
      z.object({ upTo: z.number().int().positive().optional() }),
      req.body ?? {},
    );
    await c.markRead(req.user!.id, peer, upTo);
    res.json({ ok: true });
  }),
);

cloudChatsRouter.put(
  "/chats/:peer/state",
  asyncHandler(async (req, res) => {
    const { peer } = parse(peerParam, req.params);
    const s = parse(
      z.object({
        pinned: z.boolean().optional(),
        archived: z.boolean().optional(),
        unread: z.boolean().optional(),
      }),
      req.body,
    );
    await c.setState(req.user!.id, peer, s);
    res.json({ ok: true });
  }),
);

cloudChatsRouter.delete(
  "/chats/:peer",
  asyncHandler(async (req, res) => {
    const { peer } = parse(peerParam, req.params);
    const { both } = parse(
      z.object({ both: z.enum(["0", "1"]).default("0") }),
      req.query,
    );
    await c.deleteChat(req.user!.id, peer, both === "1");
    res.json({ ok: true });
  }),
);

cloudChatsRouter.post(
  "/chats/:peer/clear",
  asyncHandler(async (req, res) => {
    const { peer } = parse(peerParam, req.params);
    await c.clearHistory(req.user!.id, peer);
    res.json({ ok: true });
  }),
);

cloudChatsRouter.put(
  "/chats/:peer/settings",
  asyncHandler(async (req, res) => {
    const { peer } = parse(peerParam, req.params);
    const s = parse(
      z.object({
        timer: z
          .union([
            z.null(),
            z
              .number()
              .int()
              .min(60_000)
              .max(366 * 86_400_000),
          ])
          .optional(),
        noShare: z.boolean().optional(),
      }),
      req.body,
    );
    res.json(await c.changeSettings(req.user!.id, peer, s));
  }),
);

cloudChatsRouter.post(
  "/chats/:peer/capture",
  asyncHandler(async (req, res) => {
    const { peer } = parse(peerParam, req.params);
    const { what, story } = parse(
      z.object({
        what: z.enum(["screenshot", "recording"]),
        story: z.boolean().optional(),
      }),
      req.body,
    );
    // The owner's account (administration) is exempt: nobody is told.
    if (req.user!.role !== "owner")
      await c.capture(req.user!.id, peer, what, story === true);
    res.json({ ok: true });
  }),
);

cloudChatsRouter.delete(
  "/messages/:id",
  asyncHandler(async (req, res) => {
    const { id } = parse(z.object({ id: uuidSchema }), req.params);
    const { all } = parse(
      z.object({ all: z.enum(["0", "1"]).default("0") }),
      req.query,
    );
    await c.deleteMessage(req.user!.id, id, all === "1");
    res.json({ ok: true });
  }),
);

cloudChatsRouter.post(
  "/messages/:id/viewed",
  asyncHandler(async (req, res) => {
    const { id } = parse(z.object({ id: uuidSchema }), req.params);
    await c.viewed(req.user!.id, id);
    res.json({ ok: true });
  }),
);
