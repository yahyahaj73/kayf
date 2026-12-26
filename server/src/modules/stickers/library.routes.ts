import { randomBytes } from "crypto";
import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../../config";
import { query, queryOne, transaction } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { HttpError, badRequest, notFound } from "../../lib/http-error";
import { assertRoom } from "../../lib/storage";
import { parse, uuidSchema } from "../../lib/validate";
import {
  requireAuth,
  requireOwner,
  requirePasswordSet,
} from "../../middleware/auth";
import { notifyAll } from "../chat/chat.realtime";
import { emojiRef, loadCatalog } from "./catalog";
import { fetchPack, packName } from "./telegram";

/**
 * «مكتبة الملصقات والإيموجي» (owner): brings his packs from Telegram, names them,
 * offers them to everybody, takes them away. Nobody else sees where they came from.
 */
export const libraryRouter = Router();
libraryRouter.use(
  requireAuth,
  requirePasswordSet,
  requireOwner,
  express.json({ limit: "16kb" }),
);

const nameParam = z.object({ name: z.string().regex(/^[A-Za-z0-9_]{1,64}$/) });

async function library() {
  const rows = await query<{
    name: string;
    label: string;
    title: string;
    source: string;
    emoji: boolean;
    published: boolean;
    withdrawn: boolean;
    count: number;
    bytes: number;
    users: number;
  }>(
    `SELECT p.name, p.label, p.title, p.source, p.emoji, p.published, p.withdrawn_at IS NOT NULL AS withdrawn,
            (SELECT count(*)::int FROM stickers s WHERE s.pack = p.name) AS count,
            (SELECT COALESCE(sum(length(s.data) + COALESCE(length(s.still), 0)), 0)::int FROM stickers s WHERE s.pack = p.name) AS bytes,
            (SELECT count(*)::int FROM user_sticker_packs u WHERE u.pack = p.name) AS users
       FROM sticker_packs p ORDER BY p.withdrawn_at IS NOT NULL, p.pos, p.added_at DESC`,
  );
  const first = await query<{ pack: string }>(
    `SELECT id, pack, emoji, kind, width, height, tint FROM stickers
      WHERE idx < 8 AND pack = ANY ($1) ORDER BY idx`,
    [rows.filter((r) => !r.withdrawn).map((r) => r.name)],
  );
  return rows.map(({ source, ...r }) => ({
    ...r,
    link: `t.me/${r.emoji ? "addemoji" : "addstickers"}/${source}`,
    preview: first.filter((s) => s.pack === r.name),
  }));
}

libraryRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    res.json({ packs: await library(), canImport: !!config.telegram.token });
  }),
);

/** From a link; nobody sees it until it is published. */
libraryRouter.post(
  "/import",
  rateLimit({
    windowMs: 3600_000,
    limit: 60,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED" } },
  }),
  asyncHandler(async (req, res) => {
    const { link, label } = parse(
      z.object({
        link: z.string().min(1).max(300),
        label: z.string().trim().max(30).default(""),
      }),
      req.body,
    );
    const source = packName(link);
    if (!source) throw badRequest("NOT_A_PACK_LINK");
    const have = await queryOne<{ name: string }>(
      "SELECT name FROM sticker_packs WHERE lower(source) = lower($1) AND withdrawn_at IS NULL",
      [source],
    );
    let name = have?.name;
    if (!name) {
      if (!config.telegram.token) throw new HttpError(503, "STICKERS_OFF");
      const pack = await fetchPack(source);
      if (!pack.stickers.length) throw notFound("PACK_NOT_FOUND");
      await assertRoom(
        pack.stickers.reduce(
          (n, s) => n + s.data.length + (s.still?.length ?? 0),
          0,
        ),
      );
      name = `k${randomBytes(10).toString("hex")}`;
      await transaction(async (db) => {
        await db.query(
          `INSERT INTO sticker_packs (name, title, source, emoji, label, pos)
           VALUES ($1, $2, $3, $4, $5, (SELECT COALESCE(max(pos), 0) + 1 FROM sticker_packs))`,
          [name, pack.title, pack.name, pack.emoji, label],
        );
        for (const [i, s] of pack.stickers.entries())
          await db.query(
            `INSERT INTO stickers (pack, idx, emoji, kind, width, height, data, still, tint)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              name,
              i,
              s.emoji,
              s.kind,
              s.width,
              s.height,
              s.data,
              s.still,
              s.tint,
            ],
          );
      });
      await loadCatalog();
    } else if (label)
      await query("UPDATE sticker_packs SET label = $2 WHERE name = $1", [
        name,
        label,
      ]);
    res.status(201).json({ name, packs: await library() });
  }),
);

libraryRouter.put(
  "/order",
  asyncHandler(async (req, res) => {
    const { names } = parse(
      z.object({ names: z.array(nameParam.shape.name).max(300) }),
      req.body,
    );
    await query(
      `UPDATE sticker_packs p SET pos = o.pos
         FROM unnest($1::text[]) WITH ORDINALITY AS o(name, pos) WHERE p.name = o.name`,
      [names],
    );
    res.json({ packs: await library() });
  }),
);

libraryRouter.patch(
  "/:name",
  asyncHandler(async (req, res) => {
    const { name } = parse(nameParam, req.params);
    const c = parse(
      z.object({
        label: z.string().trim().max(30).optional(),
        published: z.boolean().optional(),
      }),
      req.body,
    );
    const r = await queryOne(
      `UPDATE sticker_packs SET label = COALESCE($2, label), published = COALESCE($3, published)
        WHERE name = $1 AND withdrawn_at IS NULL RETURNING name`,
      [name, c.label ?? null, c.published ?? null],
    );
    if (!r) throw notFound("PACK_NOT_FOUND");
    notifyAll({ type: "library" });
    res.json({ packs: await library() });
  }),
);

/**
 * «سحب الحزمة»: gone from everybody's panel and from messages already sent (they
 * show a plain emoji). The pictures are deleted; only the ids stay, so that
 * phones know what to stop showing.
 */
libraryRouter.post(
  "/:name/withdraw",
  asyncHandler(async (req, res) => {
    const { name } = parse(nameParam, req.params);
    await transaction(async (db) => {
      const r = await db.query(
        `UPDATE sticker_packs SET withdrawn_at = now(), published = false
          WHERE name = $1 AND withdrawn_at IS NULL RETURNING name`,
        [name],
      );
      if (!r.rows.length) throw notFound("PACK_NOT_FOUND");
      await db.query("DELETE FROM user_sticker_packs WHERE pack = $1", [name]);
      await db.query(
        `UPDATE users SET badge_sticker = NULL
          WHERE badge_sticker IN (SELECT id FROM stickers WHERE pack = $1)`,
        [name],
      );
      await db.query(
        "UPDATE stickers SET data = '', still = NULL WHERE pack = $1",
        [name],
      );
    });
    await loadCatalog();
    notifyAll({ type: "library" });
    res.json({ packs: await library() });
  }),
);

/** «توثيق»: with an emoji of his packs, or (null) the app's own mark. */
export const badgeRouter = Router();
badgeRouter.put(
  "/:id/badge",
  requireAuth,
  requirePasswordSet,
  requireOwner,
  express.json({ limit: "4kb" }),
  asyncHandler(async (req, res) => {
    const { id } = parse(z.object({ id: uuidSchema }), req.params);
    const { verified, emoji } = parse(
      z.object({
        verified: z.boolean(),
        emoji: uuidSchema.nullable().optional(),
      }),
      req.body,
    );
    if (emoji && !emojiRef(emoji)) throw badRequest("STICKER_NOT_FOUND");
    const r = await queryOne(
      "UPDATE users SET verified = $2, badge_sticker = $3 WHERE id = $1 AND status = 'active' RETURNING id",
      [id, verified, verified ? (emoji ?? null) : null],
    );
    if (!r) throw notFound("USER_NOT_FOUND");
    await loadCatalog();
    notifyAll({ type: "library" });
    res.json({ ok: true });
  }),
);
