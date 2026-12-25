import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../../config";
import { asyncHandler } from "../../lib/async-handler";
import { HttpError, badRequest } from "../../lib/http-error";
import { parse } from "../../lib/validate";
import { requireAuth, requirePasswordSet } from "../../middleware/auth";

/**
 * Map pictures (© OpenStreetMap). The server fetches and keeps them, so the map's
 * owner never sees which phone looks at which place, and is asked once per picture.
 */
export const mapRouter = Router();
mapRouter.use(
  requireAuth,
  requirePasswordSet,
  rateLimit({
    windowMs: 60_000,
    limit: 900,
    keyGenerator: (req) => req.user!.id,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }),
);

const MAX_BYTES = 300 * 1024;
const KEEP_BYTES = 24 * 1024 * 1024;
const LIFE_MS = 7 * 86_400_000;
const kept = new Map<string, { at: number; png: Buffer }>();
let keptBytes = 0;
const loading = new Map<string, Promise<Buffer>>();

const PNG = Buffer.from("89504e470d0a1a0a", "hex");

async function load(path: string): Promise<Buffer> {
  const r = await fetch(path, {
    headers: { "User-Agent": `Kayf/1.0 (+${config.siteUrl})` },
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  });
  if (!r.ok) throw new Error(`map ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > MAX_BYTES || !b.subarray(0, 8).equals(PNG))
    throw new Error("map: not a picture");
  return b;
}

mapRouter.get(
  "/:z/:x/:y",
  asyncHandler(async (req, res) => {
    const { z: zoom, x, y } = parse(
      z.object({
        z: z.coerce.number().int().min(1).max(18),
        x: z.coerce.number().int().min(0),
        y: z.coerce.number().int().min(0),
      }),
      req.params,
    );
    if (x >= 2 ** zoom || y >= 2 ** zoom) throw badRequest("OUTSIDE_THE_MAP");
    const key = `${zoom}/${x}/${y}`;
    let hit = kept.get(key);
    if (!hit || Date.now() - hit.at > LIFE_MS) {
      const url = config.mapTiles
        .replace("{z}", String(zoom))
        .replace("{x}", String(x))
        .replace("{y}", String(y));
      const run =
        loading.get(key) ??
        load(url).finally(() => void loading.delete(key));
      loading.set(key, run);
      let png: Buffer;
      try {
        png = await run;
      } catch {
        throw new HttpError(502, "MAP_UNAVAILABLE");
      }
      const old = kept.get(key);
      if (old) keptBytes -= old.png.length;
      kept.delete(key);
      hit = { at: Date.now(), png };
      kept.set(key, hit);
      keptBytes += png.length;
      // The oldest pictures make room.
      for (const [k, v] of kept) {
        if (keptBytes <= KEEP_BYTES) break;
        kept.delete(k);
        keptBytes -= v.png.length;
      }
    }
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "private, max-age=604800");
    res.end(hit.png);
  }),
);
