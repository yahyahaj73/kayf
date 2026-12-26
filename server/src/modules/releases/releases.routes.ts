import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createHash, timingSafeEqual } from "crypto";
import express, { NextFunction, Request, Response, Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "../../config";
import { asyncHandler } from "../../lib/async-handler";
import { badRequest, forbidden, unauthorized } from "../../lib/http-error";
import { parse, uuidSchema } from "../../lib/validate";
import {
  optionalAuth,
  requireAuth,
  requireOwner,
  requirePasswordSet,
} from "../../middleware/auth";
import * as releases from "./releases.service";

// ---------------------------------------------------------------------------
// CI: GitHub Actions uploads each new build as a DRAFT. Nothing reaches users
// until the owner publishes it.
// ---------------------------------------------------------------------------
export const ciRouter = Router();

function requireCiToken(req: Request, _res: Response, next: NextFunction) {
  const expected = config.releases.uploadToken;
  if (!expected) return next(forbidden("UPLOADS_DISABLED"));
  const given = (req.header("authorization") ?? "").replace(/^Bearer /, "");
  // Compare hashes in constant time (equal length, no timing leak).
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  if (!given || !timingSafeEqual(a, b))
    return next(unauthorized("BAD_UPLOAD_TOKEN"));
  next();
}

ciRouter.post(
  "/releases",
  rateLimit({
    windowMs: 60 * 60_000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }),
  requireCiToken,
  express.raw({
    type: "application/vnd.android.package-archive",
    limit: config.releases.maxApkBytes,
  }),
  asyncHandler(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0)
      throw badRequest("EMPTY_BODY");
    const meta = parse(
      z.object({
        "x-version-code": z.coerce.number().int().positive(),
        "x-version-name": z.string().min(1).max(40),
        "x-sha256": z.string().regex(/^[0-9a-fA-F]{64}$/),
        "x-signer-sha256": z.string().regex(/^[0-9a-fA-F:]{64,95}$/),
        "x-update-signature": z.string().regex(/^[A-Za-z0-9+/]{86}==$/),
        "x-commit-sha": z
          .string()
          .regex(/^[0-9a-f]{7,40}$/)
          .optional(),
      }),
      req.headers,
    );
    const release = await releases.uploadDraft({
      apk: req.body,
      versionCode: meta["x-version-code"],
      versionName: meta["x-version-name"],
      sha256: meta["x-sha256"],
      signerSha256: meta["x-signer-sha256"],
      updateSignature: meta["x-update-signature"],
      commitSha: meta["x-commit-sha"],
    });
    res.status(201).json({ release });
  }),
);

// ---------------------------------------------------------------------------
// Owner: Settings → تحديثات التطبيق
// ---------------------------------------------------------------------------
export const adminReleasesRouter = Router();
adminReleasesRouter.use(requireAuth, requirePasswordSet, requireOwner);

const idParam = z.object({ id: uuidSchema });

adminReleasesRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    res.json({ releases: await releases.listReleases() });
  }),
);

adminReleasesRouter.post(
  "/:id/publish",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    const body = parse(
      z.object({
        mandatory: z.boolean(),
        notes: z.string().max(2000).optional(),
      }),
      req.body,
    );
    res.json({
      release: await releases.publish(id, body.mandatory, body.notes),
    });
    void releases.warmApk(id).catch(() => undefined);
  }),
);

adminReleasesRouter.post(
  "/:id/test",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    res.json({ release: await releases.publishForTesting(id) });
    void releases.warmApk(id).catch(() => undefined);
  }),
);

adminReleasesRouter.post(
  "/:id/mandatory",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { mandatory } = parse(z.object({ mandatory: z.boolean() }), req.body);
    res.json({ release: await releases.setMandatory(id, mandatory) });
  }),
);

adminReleasesRouter.post(
  "/:id/notes",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { notes } = parse(
      z.object({ notes: z.string().max(2000) }),
      req.body,
    );
    res.json({ release: await releases.updateNotes(id, notes) });
  }),
);

adminReleasesRouter.post(
  "/:id/withdraw",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    res.json({ release: await releases.withdraw(id) });
  }),
);

adminReleasesRouter.post(
  "/:id/restore",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    res.json({ release: await releases.restore(id) });
  }),
);

adminReleasesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    await releases.remove(id);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Phones: "is there a newer version?" and the APK download (resumable).
// ---------------------------------------------------------------------------
export const publicReleasesRouter = Router();
const downloadLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});

const isOwner = (req: Request) => req.user?.role === "owner";

publicReleasesRouter.get(
  "/latest",
  optionalAuth,
  asyncHandler(async (req, res) => {
    const { versionCode } = parse(
      z.object({ versionCode: z.coerce.number().int().min(0) }),
      req.query,
    );
    res.json(await releases.latestFor(versionCode, isOwner(req)));
  }),
);

/** Each signed-in phone reports its version; the owner's report confirms a tested release. */
publicReleasesRouter.post(
  "/installed",
  optionalAuth,
  asyncHandler(async (req, res) => {
    const { versionCode } = parse(
      z.object({ versionCode: z.number().int().positive() }),
      req.body,
    );
    res.json(await releases.recordInstalled(isOwner(req), versionCode));
  }),
);

/**
 * Supports HTTP Range requests so an interrupted download continues where it
 * stopped instead of starting over.
 */
publicReleasesRouter.get(
  "/releases/:id/apk",
  downloadLimiter,
  optionalAuth,
  asyncHandler(async (req, res) => {
    const { id } = parse(idParam, req.params);
    const { sha256, size: total } = await releases.offeredApk(id, isOwner(req));
    const send = async (start: number, end: number) => {
      if (req.method === "HEAD") return void res.end();
      await pipeline(
        Readable.from(releases.apkBytes(id, start, end)),
        res,
      ).catch(
        () => res.destroy(), // the phone went away, or the build was deleted
      );
      // The next phone gets it from memory.
      void releases.warmApk(id).catch(() => undefined);
    };
    const etag = `"${sha256}"`;

    res.setHeader("Content-Type", "application/vnd.android.package-archive");
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "private, no-transform");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="kayf-${sha256.slice(0, 8)}.apk"`,
    );

    const range = req.header("range");
    const ifRange = req.header("if-range");
    const rangeAllowed = range && (!ifRange || ifRange === etag);
    const m = rangeAllowed ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;

    if (m && (m[1] || m[2])) {
      let start = m[1] ? Number(m[1]) : total - Number(m[2]);
      let end = m[1] && m[2] ? Number(m[2]) : total - 1;
      start = Math.max(0, start);
      end = Math.min(total - 1, end);
      if (start > end || start >= total) {
        res.status(416).setHeader("Content-Range", `bytes */${total}`).end();
        return;
      }
      res.status(206);
      res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
      res.setHeader("Content-Length", String(end - start + 1));
      return send(start, end);
    }

    res.setHeader("Content-Length", String(total));
    await send(0, total - 1);
  }),
);
