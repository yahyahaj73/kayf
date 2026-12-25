import { Router } from "express";
import { z } from "zod";
import { query, queryOne } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { badRequest, notFound } from "../../lib/http-error";
import { openJson, sealJson } from "../../lib/seal";
import { parse, uuidSchema } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import { extras } from "./extras";
import { dropFiles } from "./file-refs";
import { notify } from "../chat/chat.realtime";
import { notifyStory } from "../push/push.service";

/**
 * Cloud stories and «ذكرياتي». The media is uploaded first (/api/files); here
 * the details are saved (sealed) and the audience may download the file.
 */
export const cloudStoriesRouter = Router();
cloudStoriesRouter.use(requireAuth, requirePasswordSet);

const meta = z.object({
  kind: z.enum(["image", "video", "text"]),
  text: z.string().max(700).optional(),
  bg: z.tuple([z.string().max(20), z.string().max(20)]).optional(),
  gallery: z.boolean().optional(),
  ...extras,
  width: z.number().int().positive().max(20000).optional(),
  height: z.number().int().positive().max(20000).optional(),
  duration: z.number().min(0).max(3600).optional(),
  mime: z.string().max(100).optional(),
});
type Meta = z.infer<typeof meta>;

async function ownFile(me: string, fileId: string) {
  const f = await queryOne(
    "SELECT 1 FROM cloud_files WHERE id = $1 AND owner_id = $2 AND complete",
    [fileId, me],
  );
  if (!f) throw badRequest("FILE_NOT_READY");
}

cloudStoriesRouter.post(
  "/stories",
  asyncHandler(async (req, res) => {
    const me = req.user!.id;
    const b = parse(
      meta.extend({
        fileId: uuidSchema.optional(),
        hours: z.union([z.literal(12), z.literal(24), z.literal(48)]),
        audience: z.array(uuidSchema).min(1).max(5000),
      }),
      req.body,
    );
    if (b.kind !== "text" && !b.fileId) throw badRequest("FILE_REQUIRED");
    if (b.fileId) await ownFile(me, b.fileId);
    // Only current friends can be in the audience.
    const rows = await query<{ id: string }>(
      `SELECT CASE WHEN user_a = $1 THEN user_b ELSE user_a END AS id
         FROM friendships WHERE (user_a = $1 OR user_b = $1)
          AND (CASE WHEN user_a = $1 THEN user_b ELSE user_a END) = ANY ($2::uuid[])`,
      [me, b.audience],
    );
    const audience = rows.map((r) => r.id);
    if (!audience.length) throw badRequest("NO_AUDIENCE");
    const { fileId, hours, audience: _a, ...m } = b;
    const r = await queryOne<{ id: string }>(
      `INSERT INTO stories (owner_id, audience, expires_at, meta, file_id)
       VALUES ($1, $2, now() + ($3 || ' hours')::interval, $4, $5) RETURNING id`,
      [me, audience, String(hours), sealJson(m), fileId ?? null],
    );
    if (fileId)
      for (const id of audience)
        await query(
          "INSERT INTO cloud_file_access (file_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
          [fileId, id],
        );
    res.status(201).json({ id: r!.id, audience });
    for (const id of [me, ...audience])
      notify(id, { type: "chat", peer: me, ev: "story" });
    void notifyStory(me, audience).catch(() => undefined);
  }),
);

/** Stories I can see now: mine and friends' (alive, or pinned to the profile). */
cloudStoriesRouter.get(
  "/stories",
  asyncHandler(async (req, res) => {
    const me = req.user!.id;
    const rows = await query<{
      id: string;
      owner_id: string;
      meta: Buffer;
      file_id: string | null;
      pinned: boolean;
      created_at: Date;
      expires_at: Date;
      seen: boolean;
      views: number;
    }>(
      `SELECT s.id, s.owner_id, s.meta, s.file_id, s.pinned, s.created_at, s.expires_at,
              EXISTS (SELECT 1 FROM story_views v WHERE v.story_id = s.id AND v.viewer_id = $1) AS seen,
              CASE WHEN s.owner_id = $1 THEN (SELECT count(*)::int FROM story_views v WHERE v.story_id = s.id) ELSE 0 END AS views
         FROM stories s
        WHERE s.meta IS NOT NULL AND (s.pinned OR s.expires_at > now())
          AND (s.owner_id = $1 OR ($1 = ANY (s.audience) AND EXISTS (
                SELECT 1 FROM friendships f
                 WHERE (f.user_a = s.owner_id AND f.user_b = $1) OR (f.user_b = s.owner_id AND f.user_a = $1))))
        ORDER BY s.created_at`,
      [me],
    );
    res.json({
      stories: rows.map((r) => ({
        ...openJson<Meta>(r.meta),
        id: r.id,
        owner: r.owner_id,
        fileId: r.file_id,
        pinned: r.pinned,
        at: r.created_at.getTime(),
        expiresAt: r.expires_at.getTime(),
        seen: r.seen,
        views: r.views,
      })),
    });
  }),
);

// ---------- «ذكرياتي» ----------

cloudStoriesRouter.get(
  "/memories",
  asyncHandler(async (req, res) => {
    const rows = await query<{
      id: string;
      file_id: string | null;
      meta: Buffer;
      created_at: Date;
    }>(
      "SELECT id, file_id, meta, created_at FROM memories WHERE user_id = $1 ORDER BY created_at DESC",
      [req.user!.id],
    );
    res.json({
      memories: rows.map((r) => ({
        ...openJson<Meta>(r.meta),
        id: r.id,
        fileId: r.file_id,
        at: r.created_at.getTime(),
      })),
    });
  }),
);

cloudStoriesRouter.post(
  "/memories",
  asyncHandler(async (req, res) => {
    const me = req.user!.id;
    const b = parse(
      meta.extend({
        fileId: uuidSchema,
        at: z.number().int().positive().optional(),
      }),
      req.body,
    );
    await ownFile(me, b.fileId);
    const { fileId, at, ...m } = b;
    const r = await queryOne<{ id: string }>(
      "INSERT INTO memories (user_id, file_id, meta, created_at) VALUES ($1, $2, $3, COALESCE($4, now())) RETURNING id",
      [me, fileId, sealJson(m), at ? new Date(at) : null],
    );
    notify(me, { type: "chat", peer: me, ev: "memories" });
    res.status(201).json({ id: r!.id });
  }),
);

cloudStoriesRouter.delete(
  "/memories/:id",
  asyncHandler(async (req, res) => {
    const { id } = parse(z.object({ id: uuidSchema }), req.params);
    const r = await query<{ file_id: string | null }>(
      "DELETE FROM memories WHERE id = $1 AND user_id = $2 RETURNING file_id",
      [id, req.user!.id],
    );
    if (!r.length) throw notFound("MEMORY_NOT_FOUND");
    // Its media too, when nothing else (a story, a chat) uses it.
    await dropFiles([r[0]!.file_id]);
    notify(req.user!.id, { type: "chat", peer: req.user!.id, ev: "memories" });
    res.json({ ok: true });
  }),
);
