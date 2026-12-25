import express, { Request, Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../../config";
import { query, queryOne, transaction } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { HttpError, badRequest, notFound } from "../../lib/http-error";
import { assertRoom } from "../../lib/storage";
import { parse, uuidSchema } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import { fetchPack, isPicture, packName } from "./telegram";

/** «ملصقات»: packs from Telegram links; each person keeps a list of packs. */
export const stickersRouter = Router();
const limited = (windowMs: number, limit: number) =>
  rateLimit({
    windowMs,
    limit,
    keyGenerator: (req: Request) => req.user!.id,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED" } },
  });
stickersRouter.use(
  requireAuth,
  requirePasswordSet,
  limited(60_000, 1500),
  express.json({ limit: "4kb" }),
);

const nameParam = z.object({ name: z.string().regex(/^[A-Za-z0-9_]{1,64}$/) });
const MAX_PACKS = 100;

async function packs(names: string[]) {
  const rows = await query<{
    pack: string;
    title: string;
    id: string;
    emoji: string;
    kind: string;
    width: number;
    height: number;
  }>(
    `SELECT s.pack, p.title, s.id, s.emoji, s.kind, s.width, s.height
       FROM stickers s JOIN sticker_packs p ON p.name = s.pack
      WHERE s.pack = ANY ($1) ORDER BY s.idx`,
    [names],
  );
  return names
    .map((name) => {
      const mine = rows.filter((r) => r.pack === name);
      return {
        name,
        title: mine[0]?.title ?? name,
        stickers: mine.map(({ title: _t, ...s }) => s),
      };
    })
    .filter((p) => p.stickers.length);
}

async function add(userId: string, name: string) {
  const n = await queryOne<{ n: number }>(
    "SELECT count(*)::int AS n FROM user_sticker_packs WHERE user_id = $1 AND pack <> $2",
    [userId, name],
  );
  if ((n?.n ?? 0) >= MAX_PACKS) throw badRequest("TOO_MANY_PACKS");
  await query(
    "INSERT INTO user_sticker_packs (user_id, pack) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [userId, name],
  );
}

/** My packs, the newest first. */
stickersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const mine = await query<{ pack: string }>(
      "SELECT pack FROM user_sticker_packs WHERE user_id = $1 ORDER BY added_at DESC",
      [req.user!.id],
    );
    res.json({
      packs: await packs(mine.map((m) => m.pack)),
      canImport: !!config.telegram.token,
    });
  }),
);

stickersRouter.get(
  "/packs/:name",
  asyncHandler(async (req, res) => {
    const { name } = parse(nameParam, req.params);
    const [pack] = await packs([name]);
    if (!pack) throw notFound("PACK_NOT_FOUND");
    const mine = await queryOne(
      "SELECT 1 FROM user_sticker_packs WHERE user_id = $1 AND pack = $2",
      [req.user!.id, name],
    );
    res.json({ pack, mine: !!mine });
  }),
);

stickersRouter.post(
  "/import",
  limited(3600_000, 20),
  asyncHandler(async (req, res) => {
    const { link } = parse(
      z.object({ link: z.string().min(1).max(300) }),
      req.body,
    );
    const name = packName(link);
    if (!name) throw badRequest("NOT_A_PACK_LINK");
    // Already here (whatever the capitals in the link).
    let have = await queryOne<{ name: string }>(
      "SELECT name FROM sticker_packs WHERE lower(name) = lower($1)",
      [name],
    );
    if (!have) {
      if (!config.telegram.token) throw new HttpError(503, "STICKERS_OFF");
      const pack = await fetchPack(name);
      if (!pack.stickers.length) throw notFound("PACK_NOT_FOUND");
      const bytes = pack.stickers.reduce(
        (n, s) => n + s.data.length + (s.still?.length ?? 0),
        0,
      );
      await assertRoom(bytes);
      await transaction(async (db) => {
        const made = await db.query(
          "INSERT INTO sticker_packs (name, title) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING name",
          [pack.name, pack.title],
        );
        if (!made.rows.length) return; // someone else brought it meanwhile
        for (const [i, s] of pack.stickers.entries())
          await db.query(
            `INSERT INTO stickers (pack, idx, emoji, kind, width, height, data, still)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [pack.name, i, s.emoji, s.kind, s.width, s.height, s.data, s.still],
          );
      });
      have = { name: pack.name };
    }
    await add(req.user!.id, have.name);
    res.status(201).json({ pack: (await packs([have.name]))[0] });
  }),
);

stickersRouter.put(
  "/packs/:name",
  asyncHandler(async (req, res) => {
    const { name } = parse(nameParam, req.params);
    if (!(await queryOne("SELECT 1 FROM sticker_packs WHERE name = $1", [name])))
      throw notFound("PACK_NOT_FOUND");
    await add(req.user!.id, name);
    res.json({ ok: true });
  }),
);

stickersRouter.delete(
  "/packs/:name",
  asyncHandler(async (req, res) => {
    const { name } = parse(nameParam, req.params);
    await query(
      "DELETE FROM user_sticker_packs WHERE user_id = $1 AND pack = $2",
      [req.user!.id, name],
    );
    res.json({ ok: true });
  }),
);

/** One sticker: a picture, an animation (JSON) or a WebM clip; `still=1`: the clip's picture. */
stickersRouter.get(
  "/:id/file",
  asyncHandler(async (req, res) => {
    const { id } = parse(z.object({ id: uuidSchema }), req.params);
    const s = await queryOne<{
      kind: string;
      data: Buffer;
      still: Buffer | null;
    }>("SELECT kind, data, still FROM stickers WHERE id = $1", [id]);
    const still = req.query.still === "1";
    if (!s || (still && !s.still)) throw notFound("STICKER_NOT_FOUND");
    const data = still ? s.still! : s.data;
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    if (isPicture(data)) {
      const type =
        data[0] === 0xff ? "jpeg" : data[0] === 0x89 ? "png" : "webp";
      res.setHeader("Content-Type", `image/${type}`);
    } else if (s.kind === "animated") {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Content-Encoding", "gzip");
    } else res.setHeader("Content-Type", "video/webm");
    res.end(data);
  }),
);
