import express, { Router } from "express";
import { readChunks, writeChunks } from "../../db/chunks";
import { query, queryOne, transaction } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { badRequest, notFound } from "../../lib/http-error";
import { assertRoom } from "../../lib/storage";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";

/** 50 MB: messages + settings + «ذكرياتي» (chat media is not in the backup). */
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
const MAGIC = Buffer.from("KAYFBK1");

/**
 * Encrypted backups. The phone encrypts with a key derived from the user's
 * backup password; the server only stores the bytes (one copy, replaced).
 */
export const backupRouter = Router();
backupRouter.use(requireAuth, requirePasswordSet);

backupRouter.get(
  "/info",
  asyncHandler(async (req, res) => {
    const b = await queryOne<{ size_bytes: number; updated_at: Date }>(
      "SELECT size_bytes, updated_at FROM backups WHERE user_id = $1",
      [req.user!.id],
    );
    res.json({
      backup: b ? { size: b.size_bytes, updatedAt: b.updated_at } : null,
    });
  }),
);

backupRouter.put(
  "/",
  express.raw({ type: "application/octet-stream", limit: MAX_BACKUP_BYTES }),
  asyncHandler(async (req, res) => {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    // Only our encrypted format (magic + salt + iv + ciphertext).
    if (
      body.length < MAGIC.length + 16 + 12 + 16 ||
      !body.subarray(0, MAGIC.length).equals(MAGIC)
    )
      throw badRequest("BAD_BACKUP");
    const me = req.user!.id;
    await assertRoom(body.length);
    await transaction(async (db) => {
      await db.query("DELETE FROM backups WHERE user_id = $1", [me]);
      await db.query(
        "INSERT INTO backups (user_id, size_bytes) VALUES ($1, $2)",
        [me, body.length],
      );
      await writeChunks(db, "backup", me, body);
    });
    res.json({ size: body.length, updatedAt: new Date() });
  }),
);

backupRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const data = await readChunks("backup", req.user!.id);
    if (!data) throw notFound("NO_BACKUP");
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Length", data.length);
    res.end(data);
  }),
);

backupRouter.delete(
  "/",
  asyncHandler(async (req, res) => {
    await query("DELETE FROM backups WHERE user_id = $1", [req.user!.id]);
    res.status(204).end();
  }),
);
