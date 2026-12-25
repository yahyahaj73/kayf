import { dropFiles } from "../cloud/file-refs";
import express, { Router } from "express";
import { z } from "zod";
import { readChunks, writeChunks } from "../../db/chunks";
import { query, queryOne, transaction } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { badRequest, notFound } from "../../lib/http-error";
import { assertRoom } from "../../lib/storage";
import { parse, uuidSchema } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import { MAX_FILE_BYTES } from "../chat/files";
import { notifyStory } from "../push/push.service";

/**
 * Stories. Raw encrypted bytes in (mounted before the JSON parser), only the
 * owner and the chosen friends can fetch them; views are recorded for the
 * owner («من شاف»). Text stories have no file (the text rides in the Olm key
 * message).
 */
export const storiesRouter = Router();
storiesRouter.use(requireAuth, requirePasswordSet);

const idParam = z.object({ id: uuidSchema });

interface StoryRow {
  id: string;
  owner_id: string;
  audience: string[];
  pinned: boolean;
  expires_at: Date;
}

async function visible(id: string, viewer: string) {
  const s = await queryOne<StoryRow>(
    "SELECT id, owner_id, audience, pinned, expires_at FROM stories WHERE id = $1",
    [id],
  );
  if (!s) return null;
  if (s.owner_id === viewer) return s;
  if (!s.audience.includes(viewer)) return null;
  if (!s.pinned && s.expires_at <= new Date()) return null;
  // Still friends (an unfriend or block hides it at once).
  const f = await queryOne<{ x: number }>(
    `SELECT 1 AS x FROM friendships
      WHERE (user_a = $1 AND user_b = $2) OR (user_a = $2 AND user_b = $1)`,
    [s.owner_id, viewer],
  );
  return f ? s : null;
}

storiesRouter.post(
  "/",
  express.raw({ type: "application/octet-stream", limit: MAX_FILE_BYTES }),
  asyncHandler(async (req, res) => {
    const q = parse(
      z.object({
        hours: z.enum(["12", "24", "48"]),
        audience: z.string().max(8000),
      }),
      req.query,
    );
    const wanted = q.audience.split(",").filter(Boolean);
    if (!wanted.every((x) => uuidSchema.safeParse(x).success))
      throw badRequest("VALIDATION_ERROR");
    const me = req.user!.id;
    // Only current friends can be in the audience.
    const rows = await query<{ id: string }>(
      `SELECT CASE WHEN user_a = $1 THEN user_b ELSE user_a END AS id
         FROM friendships WHERE (user_a = $1 OR user_b = $1)
          AND (CASE WHEN user_a = $1 THEN user_b ELSE user_a END) = ANY ($2::uuid[])`,
      [me, wanted],
    );
    const audience = rows.map((r) => r.id);
    if (!audience.length) throw badRequest("NO_AUDIENCE");
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    await assertRoom(body.length);
    const id = await transaction(async (db) => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO stories (owner_id, audience, size_bytes, expires_at)
         VALUES ($1, $2, $3, now() + ($4 || ' hours')::interval) RETURNING id`,
        [me, audience, body.length, q.hours],
      );
      const sid = r.rows[0]!.id;
      if (body.length) await writeChunks(db, "story", sid, body);
      return sid;
    });
    res.status(201).json({ id, audience });
    // Notifications after the answer, so posting stays fast.
    void notifyStory(me, audience).catch(() => undefined);
  }),
);

storiesRouter.get(
  "/:id/file",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    const s = await visible(id, req.user!.id);
    const data = s ? await readChunks("story", s.id) : null;
    if (!data) throw notFound("STORY_NOT_FOUND");
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Length", data.length);
    res.end(data);
  }),
);

storiesRouter.post(
  "/:id/view",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    const s = await visible(id, req.user!.id);
    if (!s) throw notFound("STORY_NOT_FOUND");
    if (s.owner_id !== req.user!.id) {
      await query(
        "INSERT INTO story_views (story_id, viewer_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [id, req.user!.id],
      );
    }
    res.status(204).end();
  }),
);

/** «من شاف»: owner only; names as the owner calls them. */
storiesRouter.get(
  "/:id/views",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    const me = req.user!.id;
    const s = await queryOne<{ id: string }>(
      "SELECT id FROM stories WHERE id = $1 AND owner_id = $2",
      [id, me],
    );
    if (!s) throw notFound("STORY_NOT_FOUND");
    const rows = await query<{
      id: string;
      display_name: string;
      custom: string | null;
      viewed_at: Date;
    }>(
      `SELECT u.id, u.display_name, fn.name AS custom, v.viewed_at
         FROM story_views v JOIN users u ON u.id = v.viewer_id
         LEFT JOIN friend_names fn ON fn.owner_id = $2 AND fn.friend_id = u.id
        WHERE v.story_id = $1 ORDER BY v.viewed_at DESC`,
      [id, me],
    );
    res.json({
      views: rows.map((r) => ({
        id: r.id,
        displayName: r.custom ?? r.display_name,
        viewedAt: r.viewed_at,
      })),
    });
  }),
);

storiesRouter.put(
  "/:id/pin",
  express.json({ limit: "1kb" }),
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { pinned } = parse(z.object({ pinned: z.boolean() }), req.body);
    const r = await query<{ id: string }>(
      "UPDATE stories SET pinned = $3 WHERE id = $1 AND owner_id = $2 RETURNING id",
      [id, req.user!.id, pinned],
    );
    if (!r.length) throw notFound("STORY_NOT_FOUND");
    res.status(204).end();
  }),
);

storiesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    await deleteStories("s.id = $1 AND s.owner_id = $2", [id, req.user!.id]);
    res.status(204).end();
  }),
);

/** Which of these stories still exist for me (the app drops the rest). */
storiesRouter.post(
  "/alive",
  express.json({ limit: "32kb" }),
  asyncHandler(async (req, res) => {
    const { ids } = parse(
      z.object({ ids: z.array(uuidSchema).max(500) }),
      req.body,
    );
    const me = req.user!.id;
    const rows = await query<{ id: string; pinned: boolean; views: number }>(
      `SELECT s.id, s.pinned,
              (SELECT count(*)::int FROM story_views v WHERE v.story_id = s.id) AS views
         FROM stories s
        WHERE s.id = ANY ($1::uuid[])
          AND (s.pinned OR s.expires_at > now())
          AND (s.owner_id = $2 OR ($2 = ANY (s.audience) AND EXISTS (
                SELECT 1 FROM friendships f
                 WHERE (f.user_a = s.owner_id AND f.user_b = $2) OR (f.user_b = s.owner_id AND f.user_a = $2))))`,
      [ids, me],
    );
    // View counts only for my own stories.
    const mine = new Set(
      (
        await query<{ id: string }>(
          "SELECT id FROM stories WHERE owner_id = $1 AND id = ANY ($2::uuid[])",
          [me, ids],
        )
      ).map((r) => r.id),
    );
    res.json({
      alive: rows.map((r) => ({
        id: r.id,
        pinned: r.pinned,
        views: mine.has(r.id) ? r.views : undefined,
      })),
    });
  }),
);

/** Deletes stories with their media (unless something else still uses the file). */
async function deleteStories(where: string, params: unknown[] = []) {
  const gone = await query<{ file_id: string | null }>(
    `DELETE FROM stories s WHERE ${where} RETURNING file_id`,
    params,
  );
  await dropFiles(gone.map((g) => g.file_id));
}

/** Expired, unpinned stories are deleted (hourly, with the chat purge). */
export async function purgeStories() {
  await deleteStories("NOT s.pinned AND s.expires_at < now()");
}
