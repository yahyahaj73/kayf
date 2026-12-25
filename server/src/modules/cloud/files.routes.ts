import express, { Response, Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { config } from "../../config";
import { pool, query, queryOne } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { badRequest, forbidden, notFound } from "../../lib/http-error";
import { assertRoom } from "../../lib/storage";
import { open, seal } from "../../lib/seal";
import { parse, uuidSchema } from "../../lib/validate";
import {
  requireAuth,
  requireOwner,
  requirePasswordSet,
} from "../../middleware/auth";

/**
 * Media for cloud chats, stories and «ذكرياتي». Uploaded piece by piece (2 MB),
 * so a 500 MB video never sits in the server's memory and a dropped connection
 * resumes. Each piece is sealed at rest. Downloads support Range (video seeking).
 */
export const CHUNK = 2 * 1024 * 1024;
/** 5 minutes of the strongest 4K. */
export const MAX_FILE = 1536 * 1024 * 1024;

export const filesRouter = Router();
filesRouter.use(
  requireAuth,
  requirePasswordSet,
  // A long video is many pieces: a roomier limit than the rest of the API.
  rateLimit({
    windowMs: 60_000,
    limit: 1500,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }),
);

const idParam = z.object({ id: uuidSchema });

/** May `me` download this file? The uploader, or anyone it was shared with. */
export async function canRead(me: string, fileId: string) {
  const f = await queryOne<{ owner_id: string }>(
    "SELECT owner_id FROM cloud_files WHERE id = $1 AND complete",
    [fileId],
  );
  if (!f) return false;
  if (f.owner_id === me) return true;
  return !!(await queryOne(
    "SELECT 1 FROM cloud_file_access WHERE file_id = $1 AND user_id = $2",
    [fileId, me],
  ));
}

filesRouter.post(
  "/",
  express.json({ limit: "4kb" }),
  asyncHandler(async (req, res) => {
    const { size, mime } = parse(
      z.object({
        size: z.number().int().min(1).max(MAX_FILE),
        mime: z
          .string()
          .max(100)
          .regex(/^[\w.+-]+\/[\w.+-]+(; ?[\w-]+=[\w.,"-]+)*$/),
      }),
      req.body,
    );
    await assertRoom(size);
    const chunks = Math.ceil(size / CHUNK);
    const r = await queryOne<{ id: string }>(
      "INSERT INTO cloud_files (owner_id, size_bytes, mime, chunks) VALUES ($1, $2, $3, $4) RETURNING id",
      [req.user!.id, size, mime, chunks],
    );
    res.status(201).json({ id: r!.id, chunkSize: CHUNK, chunks });
  }),
);

/** Which pieces are already here (to resume an interrupted upload). */
filesRouter.get(
  "/:id/chunks",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    const f = await queryOne<{ owner_id: string }>(
      "SELECT owner_id FROM cloud_files WHERE id = $1",
      [id],
    );
    if (!f || f.owner_id !== req.user!.id) throw notFound("FILE_NOT_FOUND");
    const rows = await query<{ idx: number }>(
      "SELECT idx FROM cloud_file_chunks WHERE file_id = $1 ORDER BY idx",
      [id],
    );
    res.json({ have: rows.map((r) => r.idx) });
  }),
);

filesRouter.put(
  "/:id/chunks/:idx",
  express.raw({ type: "application/octet-stream", limit: CHUNK + 1024 }),
  asyncHandler(async (req, res) => {
    const { id, idx } = parse(
      z.object({ id: uuidSchema, idx: z.coerce.number().int().min(0) }),
      req.params,
    );
    const f = await queryOne<{
      owner_id: string;
      size_bytes: string;
      chunks: number;
      complete: boolean;
    }>(
      "SELECT owner_id, size_bytes, chunks, complete FROM cloud_files WHERE id = $1",
      [id],
    );
    if (!f || f.owner_id !== req.user!.id) throw notFound("FILE_NOT_FOUND");
    if (f.complete) throw badRequest("FILE_COMPLETE");
    if (idx >= f.chunks) throw badRequest("BAD_CHUNK");
    const body = Buffer.isBuffer(req.body)
      ? (req.body as Buffer)
      : Buffer.alloc(0);
    const expected =
      idx === f.chunks - 1 ? Number(f.size_bytes) - idx * CHUNK : CHUNK;
    if (body.length !== expected) throw badRequest("BAD_CHUNK_SIZE");
    await query(
      `INSERT INTO cloud_file_chunks (file_id, idx, data) VALUES ($1, $2, $3)
       ON CONFLICT (file_id, idx) DO UPDATE SET data = EXCLUDED.data`,
      [id, idx, seal(body)],
    );
    res.json({ ok: true });
  }),
);

filesRouter.post(
  "/:id/complete",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    const f = await queryOne<{ owner_id: string; chunks: number }>(
      "SELECT owner_id, chunks FROM cloud_files WHERE id = $1",
      [id],
    );
    if (!f || f.owner_id !== req.user!.id) throw notFound("FILE_NOT_FOUND");
    const n = await queryOne<{ n: number }>(
      "SELECT count(*)::int AS n FROM cloud_file_chunks WHERE file_id = $1",
      [id],
    );
    if ((n?.n ?? 0) !== f.chunks) throw badRequest("MISSING_CHUNKS");
    await query("UPDATE cloud_files SET complete = true WHERE id = $1", [id]);
    res.json({ ok: true });
  }),
);

/** The phone read what was sent, or it is gone (else the wait would never end). */
function canGoOn(res: Response) {
  return new Promise<void>((resolve) => {
    const go = () => {
      res.off("drain", go);
      res.off("close", go);
      resolve();
    };
    res.once("drain", go);
    res.once("close", go);
  });
}

filesRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    if (!(await canRead(req.user!.id, id))) throw notFound("FILE_NOT_FOUND");
    const f = (await queryOne<{ size_bytes: string; mime: string }>(
      "SELECT size_bytes, mime FROM cloud_files WHERE id = $1",
      [id],
    ))!;
    const size = Number(f.size_bytes);
    let start = 0;
    let end = size - 1;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.get("Range") ?? "");
    if (range && (range[1] || range[2])) {
      if (range[1]) {
        start = Number(range[1]);
        if (range[2]) end = Math.min(Number(range[2]), size - 1);
      } else start = Math.max(0, size - Number(range[2]));
      if (start > end || start >= size) {
        res.status(416).setHeader("Content-Range", `bytes */${size}`);
        return res.end();
      }
      res
        .status(206)
        .setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    }
    res.setHeader("Content-Type", f.mime);
    // Only ever data for the app: never opened as a page.
    res.setHeader("Content-Disposition", "attachment");
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Content-Length", end - start + 1);
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    // One piece at a time: never the whole file in memory.
    for (
      let idx = Math.floor(start / CHUNK);
      idx <= Math.floor(end / CHUNK);
      idx += 1
    ) {
      const r = await pool.query<{ data: Buffer }>(
        "SELECT data FROM cloud_file_chunks WHERE file_id = $1 AND idx = $2",
        [id, idx],
      );
      if (!r.rows[0]) break; // deleted while streaming
      const plain = open(r.rows[0].data);
      const from = idx === Math.floor(start / CHUNK) ? start - idx * CHUNK : 0;
      const to =
        idx === Math.floor(end / CHUNK) ? end - idx * CHUNK + 1 : plain.length;
      if (res.destroyed) return; // the phone went away
      if (!res.write(plain.subarray(from, to))) await canGoOn(res);
    }
    res.end();
  }),
);

/** Uploads never finished for a day are dropped (hourly). */
export async function purgeUnfinishedFiles() {
  await query(
    "DELETE FROM cloud_files WHERE NOT complete AND created_at < now() - interval '1 day'",
  );
}

// ---------- لوحة التحكم: storage (temporary «تفضية الوسائط») ----------

export const adminStorageRouter = Router();
adminStorageRouter.use(requireAuth, requirePasswordSet, requireOwner);

adminStorageRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const db = await queryOne<{ n: string }>(
      "SELECT pg_database_size(current_database()) AS n",
    );
    const media = await queryOne<{ n: string; c: number }>(
      "SELECT COALESCE(sum(size_bytes), 0) AS n, count(*)::int AS c FROM cloud_files WHERE complete",
    );
    res.json({
      databaseBytes: Number(db?.n ?? 0),
      limitBytes: config.storageLimitBytes,
      warnBytes: Math.round(config.storageLimitBytes * 0.78),
      mediaBytes: Number(media?.n ?? 0),
      mediaFiles: media?.c ?? 0,
    });
  }),
);

/** Deletes every photo / video / file / voice from the server (messages stay: «انحذف الملف»). */
adminStorageRouter.post(
  "/purge-media",
  express.json({ limit: "1kb" }),
  asyncHandler(async (req, res) => {
    const { confirm } = parse(
      z.object({ confirm: z.literal("DELETE_ALL_MEDIA") }),
      req.body,
    );
    if (!confirm) throw forbidden();
    const r = await query<{ id: string }>(
      "DELETE FROM cloud_files RETURNING id",
    );
    // Lets Postgres reuse the freed space (the free plan has 1 GB).
    await pool.query("VACUUM cloud_file_chunks").catch(() => undefined);
    res.json({ deleted: r.length });
  }),
);
