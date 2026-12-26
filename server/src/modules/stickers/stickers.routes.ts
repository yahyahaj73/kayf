import express, { Request, Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { query, queryOne } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { badRequest, notFound } from "../../lib/http-error";
import { parse, uuidSchema } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import { packId, packTitle, withdrawnIds } from "./catalog";
import { isPicture } from "./telegram";

/** «ملصقات»: packs offered by the owner; each person keeps a list of packs. */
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
    label: string;
    is_emoji: boolean;
    id: string;
    emoji: string;
    kind: string;
    width: number;
    height: number;
    tint: boolean;
  }>(
    `SELECT s.pack, p.label, p.emoji AS is_emoji, s.id, s.emoji, s.kind, s.width, s.height, s.tint
       FROM stickers s JOIN sticker_packs p ON p.name = s.pack
      WHERE s.pack = ANY ($1) AND p.withdrawn_at IS NULL ORDER BY s.idx`,
    [names],
  );
  return names
    .map((name) => {
      const mine = rows.filter((r) => r.pack === name);
      return {
        name,
        title: packTitle(mine[0]?.label ?? ""),
        label: mine[0]?.label ?? "",
        emoji: !!mine[0]?.is_emoji,
        stickers: mine.map(({ label: _l, is_emoji: _e, ...s }) => s),
      };
    })
    .filter((p) => p.stickers.length);
}

/** «اقتراحات شات كيف»: what the owner offers, with its first few. */
async function suggested() {
  const rows = await query<{
    name: string;
    label: string;
    emoji: boolean;
    count: number;
  }>(
    `SELECT name, label, emoji, (SELECT count(*)::int FROM stickers s WHERE s.pack = p.name) AS count
       FROM sticker_packs p WHERE published AND withdrawn_at IS NULL ORDER BY pos, added_at DESC`,
  );
  const first = await query<{ pack: string }>(
    `SELECT id, pack, emoji, kind, width, height, tint FROM stickers
      WHERE idx < 5 AND pack = ANY ($1) ORDER BY idx`,
    [rows.map((r) => r.name)],
  );
  return rows.map((r) => ({
    ...r,
    title: packTitle(r.label),
    preview: first.filter((s) => s.pack === r.name),
  }));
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
      // Bringing packs from links is the owner's (library.routes.ts).
      canImport: false,
      suggested: await suggested(),
      gone: withdrawnIds(),
    });
  }),
);

stickersRouter.get(
  "/packs/:name",
  asyncHandler(async (req, res) => {
    const { name } = parse(nameParam, req.params);
    const [pack] = await packs([packId(name)]);
    if (!pack) throw notFound("PACK_NOT_FOUND");
    const mine = await queryOne(
      "SELECT 1 FROM user_sticker_packs WHERE user_id = $1 AND pack = $2",
      [req.user!.id, pack.name],
    );
    const offered = await queryOne(
      "SELECT 1 FROM sticker_packs WHERE name = $1 AND published",
      [pack.name],
    );
    res.json({ pack, mine: !!mine, offered: !!offered });
  }),
);

stickersRouter.put(
  "/packs/:name",
  asyncHandler(async (req, res) => {
    const { name } = parse(nameParam, req.params);
    // Only what the owner offers (he may use any of his).
    const ok = await queryOne(
      "SELECT 1 FROM sticker_packs WHERE name = $1 AND withdrawn_at IS NULL AND (published OR $2)",
      [name, req.user!.role === "owner"],
    );
    if (!ok) throw notFound("PACK_NOT_FOUND");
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
    if (!s || !s.data.length || (still && !s.still))
      throw notFound("STICKER_NOT_FOUND");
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
