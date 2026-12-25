import { randomBytes } from "crypto";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { createGzip } from "zlib";
import { z } from "zod";
import { config } from "../../config";
import { queryOne } from "../../db/pool";
import { asyncHandler } from "../../lib/async-handler";
import { audit } from "../../lib/audit";
import { HttpError, notFound, unauthorized } from "../../lib/http-error";
import { verifyPassword } from "../../lib/password";
import { SealStream } from "../../lib/sealed-stream";
import { parse } from "../../lib/validate";
import {
  requireAuth,
  requireOwner,
  requirePasswordSet,
} from "../../middleware/auth";
import { dump } from "./dump";

/**
 * «نسخة احتياطية للسيرفر» (owner only, with his password). The file is
 * encrypted to BACKUP_PUBLIC_KEY while it is made: nobody else can open it, not
 * even someone who gets into the owner's account.
 */
export const serverBackupRouter = Router();
const TICKET_MS = 60_000;
/** One-time addresses the phone's browser downloads from. */
const tickets = new Map<string, { until: number; owner: string }>();
let running = false;

serverBackupRouter.post(
  "/admin/server-backup",
  requireAuth,
  requirePasswordSet,
  requireOwner,
  rateLimit({
    windowMs: 60 * 60_000,
    limit: 6,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED" } },
  }),
  asyncHandler(async (req, res) => {
    const { password } = parse(
      z.object({ password: z.string().min(1).max(128) }),
      req.body,
    );
    if (!config.backupPublicKey) throw new HttpError(503, "BACKUP_OFF");
    const u = await queryOne<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = $1",
      [req.user!.id],
    );
    if (!u || !(await verifyPassword(u.password_hash, password)))
      throw unauthorized("INVALID_CREDENTIALS");
    for (const [k, t] of tickets) if (t.until < Date.now()) tickets.delete(k);
    const ticket = randomBytes(32).toString("base64url");
    tickets.set(ticket, { until: Date.now() + TICKET_MS, owner: req.user!.id });
    res.json({ path: `/api/server-backup/${ticket}` });
  }),
);

serverBackupRouter.get(
  "/server-backup/:ticket",
  asyncHandler(async (req, res) => {
    const id = String(req.params.ticket);
    const t = tickets.get(id);
    tickets.delete(id);
    if (!t || t.until < Date.now() || !config.backupPublicKey)
      throw notFound("LINK_EXPIRED");
    if (running) throw new HttpError(409, "BACKUP_RUNNING");
    running = true;
    try {
      await audit("server.backup", t.owner, null);
      const day = new Date().toISOString().slice(0, 10);
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="kayf-server-${day}.kayfbak"`,
      );
      await pipeline(
        Readable.from(dump()),
        createGzip(),
        new SealStream(config.backupPublicKey),
        res,
      );
    } catch (e) {
      // Already sending: the connection is cut, and a cut file never opens.
      if (!res.headersSent) throw e;
      console.error("server backup stopped:", (e as Error).message);
      res.destroy();
    } finally {
      running = false;
    }
  }),
);
