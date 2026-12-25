import express, { Router } from "express";
import { z } from "zod";
import { readChunks, writeChunks } from "../../db/chunks";
import { query, queryOne, transaction } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { badRequest, notFound } from "../../lib/http-error";
import { assertRoom } from "../../lib/storage";
import { parse, uuidSchema } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import { assertCanChat } from "./chat.service";

/** 25 MB of content + the encryption tag. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024 + 1024;

/**
 * Encrypted attachments. Raw bytes in, raw bytes out: mounted before the JSON
 * body parser. Only the sender and the recipient can fetch a file.
 */
export const chatFilesRouter = Router();
chatFilesRouter.use(requireAuth, requirePasswordSet);

chatFilesRouter.post(
  "/",
  express.raw({ type: "application/octet-stream", limit: MAX_FILE_BYTES }),
  asyncHandler(async (req, res) => {
    const { to } = parse(z.object({ to: uuidSchema }), req.query);
    await assertCanChat(req.user!.id, to);
    if (!Buffer.isBuffer(req.body) || req.body.length < 28)
      throw badRequest("EMPTY_FILE");
    const body = req.body as Buffer;
    await assertRoom(body.length);
    const id = await transaction(async (db) => {
      const r = await db.query<{ id: string }>(
        "INSERT INTO chat_files (uploader_id, recipient_id, size_bytes) VALUES ($1, $2, $3) RETURNING id",
        [req.user!.id, to, body.length],
      );
      await writeChunks(db, "chatFile", r.rows[0]!.id, body);
      return r.rows[0]!.id;
    });
    res.status(201).json({ id });
  }),
);

chatFilesRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = parse(z.object({ id: uuidSchema }), req.params);
    const f = await queryOne<{ id: string }>(
      "SELECT id FROM chat_files WHERE id = $1 AND (recipient_id = $2 OR uploader_id = $2)",
      [id, req.user!.id],
    );
    const data = f ? await readChunks("chatFile", f.id) : null;
    if (!data) throw notFound("FILE_NOT_FOUND");
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Length", data.length);
    res.end(data);
  }),
);

/** The recipient saved it (or the sender cancels): delete it from the server. */
chatFilesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = parse(z.object({ id: uuidSchema }), req.params);
    await query(
      "DELETE FROM chat_files WHERE id = $1 AND (recipient_id = $2 OR uploader_id = $2)",
      [id, req.user!.id],
    );
    res.status(204).end();
  }),
);
