import express, { Router } from "express";
import { z } from "zod";
import { query, queryOne } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { badRequest, notFound } from "../../lib/http-error";
import { parse, uuidSchema } from "../../lib/validate";
import {
  requireAuth,
  requireOwner,
  requirePasswordSet,
} from "../../middleware/auth";

/**
 * «مكتبة الأصوات»: short clips only the owner may add (≤ 30 s, ≤ 2 MB); every
 * member can browse, search and use them. Mounted before the JSON body parser:
 * uploads are the raw audio bytes.
 */
export const soundsRouter = Router();
soundsRouter.use(requireAuth, requirePasswordSet);

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_SECONDS = 31;
const MAX_SOUNDS = 500;

/** The file must really be audio of the type it claims. */
function looksLike(mime: string, b: Buffer) {
  if (mime === "audio/mp4") return b.subarray(4, 8).toString() === "ftyp";
  if (mime === "audio/wav")
    return (
      b.subarray(0, 4).toString() === "RIFF" &&
      b.subarray(8, 12).toString() === "WAVE"
    );
  if (mime === "audio/mpeg")
    return (
      b.subarray(0, 3).toString() === "ID3" ||
      (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0)
    );
  return false;
}

const idParam = z.object({ id: uuidSchema });

soundsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const rows = await query<{ id: string; title: string; duration: number }>(
      "SELECT id, title, duration FROM sounds ORDER BY created_at DESC",
    );
    res.json({ sounds: rows });
  }),
);

soundsRouter.get(
  "/:id/file",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    const s = await queryOne<{ mime: string; data: Buffer }>(
      "SELECT mime, data FROM sounds WHERE id = $1",
      [id],
    );
    if (!s) throw notFound("SOUND_NOT_FOUND");
    res.setHeader("Content-Type", s.mime);
    res.setHeader("Content-Length", s.data.length);
    res.setHeader("Cache-Control", "private, max-age=604800");
    res.end(s.data);
  }),
);

soundsRouter.post(
  "/",
  requireOwner,
  express.raw({
    type: ["audio/mp4", "audio/wav", "audio/mpeg"],
    limit: MAX_BYTES,
  }),
  asyncHandler(async (req, res) => {
    const { title, seconds } = parse(
      z.object({
        title: z.string().trim().min(1).max(60),
        seconds: z.coerce.number().positive().max(MAX_SECONDS),
      }),
      req.query,
    );
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const mime = (req.header("content-type") ?? "").split(";")[0]!.trim();
    if (body.length < 100 || !looksLike(mime, body))
      throw badRequest("BAD_AUDIO");
    const n = await queryOne<{ n: number }>(
      "SELECT count(*)::int AS n FROM sounds",
    );
    if ((n?.n ?? 0) >= MAX_SOUNDS) throw badRequest("LIBRARY_FULL");
    const s = await queryOne(
      "INSERT INTO sounds (title, mime, duration, data) VALUES ($1, $2, $3, $4) RETURNING id, title, duration",
      [title, mime, seconds, body],
    );
    res.status(201).json({ sound: s });
  }),
);

soundsRouter.delete(
  "/:id",
  requireOwner,
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    await query("DELETE FROM sounds WHERE id = $1", [id]);
    res.status(204).end();
  }),
);
