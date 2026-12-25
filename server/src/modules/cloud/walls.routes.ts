import { Router } from "express";
import { z } from "zod";
import { query, queryOne } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { badRequest, notFound } from "../../lib/http-error";
import { openJson, sealJson } from "../../lib/seal";
import { parse, uuidSchema } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";
import { sendLimiter } from "../../middleware/rate-limit";
import { notify } from "../chat/chat.realtime";
import { assertCanChat } from "../chat/chat.service";
import { systemLine } from "./chats.service";
import { dropFiles } from "./file-refs";

/**
 * «تطبيقها عند <الصديق> بعد؟»: a chat wallpaper I also put on the friend's side.
 * It shows for them at once; they keep it or remove it (only for themselves).
 */
export const wallsRouter = Router();
wallsRouter.use(requireAuth, requirePasswordSet);

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const wallSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("gradient"), colors: z.tuple([color, color]) }),
  z.object({
    kind: z.literal("design"),
    key: z.string().regex(/^[\w-]{1,40}$/),
  }),
  z.object({
    kind: z.literal("photo"),
    fileId: uuidSchema,
    dim: z.number().min(0).max(0.9),
  }),
]);
type Wall = z.infer<typeof wallSchema>;
/** A wallpaper photo is made small on the phone; nothing bigger is a wallpaper. */
const MAX_PHOTO = 8 * 1024 * 1024;

const peerParam = z.object({ peer: uuidSchema });

wallsRouter.get(
  "/walls",
  asyncHandler(async (req, res) => {
    const rows = await query<{
      id: string;
      peer_id: string;
      wall: Buffer;
      kept: boolean;
    }>("SELECT id, peer_id, wall, kept FROM chat_walls WHERE user_id = $1", [
      req.user!.id,
    ]);
    res.json({
      walls: rows.map((r) => ({
        id: r.id,
        peer: r.peer_id,
        wall: openJson<Wall>(r.wall),
        kept: r.kept,
      })),
    });
  }),
);

/** Puts my wallpaper on the friend's side of our chat. */
wallsRouter.put(
  "/chats/:peer/wall",
  sendLimiter,
  asyncHandler(async (req, res) => {
    const me = req.user!.id;
    const { peer } = parse(peerParam, req.params);
    const wall = parse(wallSchema, req.body);
    await assertCanChat(me, peer);
    const fileId = wall.kind === "photo" ? wall.fileId : null;
    if (fileId) {
      const f = await queryOne(
        "SELECT 1 FROM cloud_files WHERE id = $1 AND owner_id = $2 AND complete AND mime LIKE 'image/%' AND size_bytes <= $3",
        [fileId, me, MAX_PHOTO],
      );
      if (!f) throw badRequest("FILE_NOT_READY");
    }
    const old = await queryOne<{ file_id: string | null }>(
      "SELECT file_id FROM chat_walls WHERE user_id = $1 AND peer_id = $2",
      [peer, me],
    );
    await query(
      `INSERT INTO chat_walls (user_id, peer_id, wall, file_id) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, peer_id) DO UPDATE
         SET id = gen_random_uuid(), wall = $3, file_id = $4, kept = false, created_at = now()`,
      [peer, me, sealJson(wall), fileId],
    );
    if (fileId)
      await query(
        "INSERT INTO cloud_file_access (file_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [fileId, peer],
      );
    if (old?.file_id !== fileId) await dropFiles([old?.file_id]);
    await systemLine(me, peer, "غيّر خلفية المحادثة");
    notify(peer, { type: "chat", peer: me, ev: "walls" });
    res.json({ ok: true });
  }),
);

/** «اعتماد»: the question is answered on all my devices. */
wallsRouter.post(
  "/chats/:peer/wall/keep",
  asyncHandler(async (req, res) => {
    const { peer } = parse(peerParam, req.params);
    const { id } = parse(z.object({ id: uuidSchema }), req.body);
    const r = await queryOne(
      "UPDATE chat_walls SET kept = true WHERE id = $1 AND user_id = $2 AND peer_id = $3 RETURNING 1",
      [id, req.user!.id, peer],
    );
    if (!r) throw notFound("WALL_NOT_FOUND");
    notify(req.user!.id, { type: "chat", peer, ev: "walls" });
    res.json({ ok: true });
  }),
);

/** «إزالة» (or I chose my own): only my side; what the friend sees stays. */
wallsRouter.delete(
  "/chats/:peer/wall",
  asyncHandler(async (req, res) => {
    const { peer } = parse(peerParam, req.params);
    const r = await queryOne<{ file_id: string | null }>(
      "DELETE FROM chat_walls WHERE user_id = $1 AND peer_id = $2 RETURNING file_id",
      [req.user!.id, peer],
    );
    if (r) {
      await dropFiles([r.file_id]);
      notify(req.user!.id, { type: "chat", peer, ev: "walls" });
    }
    res.json({ ok: true });
  }),
);
