import express, { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler";
import { parse, uuidSchema } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import * as profile from "./profile.service";

const kindSchema = z.object({ kind: z.enum(["avatar", "cover"]) });

/**
 * Profile photo, cover and colour. Mounted before the JSON body parser: photo
 * uploads are raw image bytes (the app compresses them first).
 */
export const profileRouter = Router();
profileRouter.use(requireAuth, requirePasswordSet);

profileRouter.put(
  "/photo/:kind",
  express.raw({
    type: ["image/jpeg", "image/png", "image/webp"],
    limit: profile.MAX_IMAGE_BYTES,
  }),
  asyncHandler(async (req, res) => {
    const { kind } = parse(kindSchema, req.params);
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const v = await profile.setImage(req.user!.id, kind, body);
    res.json({ v });
  }),
);

profileRouter.delete(
  "/photo/:kind",
  asyncHandler(async (req, res) => {
    const { kind } = parse(kindSchema, req.params);
    await profile.removeImage(req.user!.id, kind);
    res.status(204).end();
  }),
);

profileRouter.put(
  "/settings",
  express.json({ limit: "2kb" }),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        photoVisibility: z.enum(["everyone", "friends", "nobody", "selected"]).optional(),
        color: z
          .string()
          .regex(/^[a-z0-9-]{1,24}$/)
          .nullable()
          .optional(),
      }),
      req.body,
    );
    await profile.updateSettings(req.user!.id, body);
    res.status(204).end();
  }),
);

profileRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = parse(z.object({ id: uuidSchema }), req.params);
    res.json(await profile.profileOf(req.user!.id, id));
  }),
);

profileRouter.get(
  "/:id/photo/:kind",
  asyncHandler(async (req, res) => {
    const { id, kind } = parse(
      z.object({ id: uuidSchema }).merge(kindSchema),
      req.params,
    );
    const img = await profile.getImage(req.user!.id, id, kind);
    res.setHeader("Content-Type", img.mime);
    res.setHeader("Content-Length", img.data.length);
    // Private to this signed-in viewer; the app adds ?v=<version> so a new photo is a new URL.
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.end(img.data);
  }),
);
