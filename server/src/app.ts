import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./config";
import { errorHandler, notFoundHandler } from "./middleware/error";
import { globalLimiter } from "./middleware/rate-limit";
import { adminRouter } from "./modules/admin/admin.routes";
import { authRouter } from "./modules/auth/auth.routes";
import { socialRouter } from "./modules/social/social.routes";
import {
  adminReleasesRouter,
  ciRouter,
  publicReleasesRouter,
} from "./modules/releases/releases.routes";
import { mountWebApp } from "./web";
import { chatRouter } from "./modules/chat/chat.routes";
import { mapRouter } from "./modules/map/map.routes";
import { badgeRouter, libraryRouter } from "./modules/stickers/library.routes";
import { stickersRouter } from "./modules/stickers/stickers.routes";
import { cloudChatsRouter, liveRouter } from "./modules/cloud/chats.routes";
import { cloudStoriesRouter } from "./modules/cloud/stories-memories.routes";
import { serverBackupRouter } from "./modules/server-backup/server-backup.routes";
import { wallsRouter } from "./modules/cloud/walls.routes";
import {
  adminTwoStepRouter,
  privacyRouter,
} from "./modules/account/privacy.routes";
import { adminStorageRouter, filesRouter } from "./modules/cloud/files.routes";
import { adminCallsRouter, callsRouter } from "./modules/calls/calls.routes";
import { presenceRouter } from "./modules/presence/presence.routes";
import { sessionsRouter } from "./modules/sessions/sessions.routes";
import { chatFilesRouter } from "./modules/chat/files";
import { pushRouter } from "./modules/push/push.routes";
import { backupRouter } from "./modules/backup/backup.routes";
import { storiesRouter } from "./modules/stories/stories.routes";
import { soundsRouter } from "./modules/sounds/sounds.routes";
import { profileRouter } from "./modules/profile/profile.routes";
import { accountRouter } from "./modules/account/account.routes";
import { realClientIp } from "./middleware/client-ip";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  // Behind one reverse proxy (nginx / Caddy / a load balancer) in production,
  // so req.ip is the real client IP for rate limiting.
  app.set("trust proxy", config.trustProxy);
  // On Render the real phone IP comes from Cloudflare (see client-ip.ts):
  // used for rate limiting and for the sessions screen.
  app.use(realClientIp);

  app.use(
    helmet({
      // API responses: lock everything down. Web pages set their own CSP (see web.ts).
      contentSecurityPolicy: {
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
      hsts: { maxAge: 63_072_000, includeSubDomains: true, preload: true },
    }),
  );
  app.use(
    cors({
      // Same-origin web app and native apps need no CORS. Only a web app hosted
      // on another domain must be listed in CORS_ORIGINS.
      origin: (origin, cb) =>
        cb(null, !origin || config.corsOrigins.includes(origin)),
      methods: ["GET", "HEAD", "POST", "PUT", "DELETE"],
      allowedHeaders: [
        "Authorization",
        "Content-Type",
        "Range",
        "If-Range",
        "X-App-Version",
        "X-App-Version-Name",
        "X-Platform",
        "X-Device-Name",
        "X-Device-Id",
      ],
      exposedHeaders: ["Content-Range", "Accept-Ranges", "ETag"],
      maxAge: 600,
    }),
  );
  // CI uploads raw APK bytes; mounted before the small JSON body parser.
  app.use("/api/ci", ciRouter);
  // Cloud media: 2 MB pieces (raw), before the JSON body parser.
  app.use("/api/files", filesRouter);
  // Many small pictures at once: their own limits.
  app.use("/api/map", mapRouter);
  app.use("/api/stickers", stickersRouter);
  app.use("/api/admin/stickers", libraryRouter);
  app.use("/api/admin/users", badgeRouter);
  // Encrypted attachments: raw bytes, before the JSON body parser.
  app.use("/api/chat/files", chatFilesRouter);
  // Encrypted backups: raw bytes, before the JSON body parser.
  app.use("/api/backup", globalLimiter, backupRouter);
  // Encrypted stories: raw bytes, before the JSON body parser.
  app.use("/api/stories", globalLimiter, storiesRouter);
  // Profile photos: raw image bytes, before the JSON body parser.
  app.use("/api/profile", globalLimiter, profileRouter);
  app.use("/api/sounds", globalLimiter, soundsRouter);
  // Encrypted chat messages are larger than other requests.
  app.use("/api/chat/messages", express.json({ limit: "128kb" }));
  app.use("/api/c", express.json({ limit: "64kb" }));
  // Call offers with video carry many codecs.
  app.use("/api/calls/group", express.json({ limit: "220kb" }));
  app.use("/api/calls", express.json({ limit: "80kb" }));
  app.use(express.json({ limit: "20kb" }));
  app.use(globalLimiter);

  // Every API response is private and must not be cached by proxies.
  app.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/admin/releases", adminReleasesRouter);
  app.use("/api/admin/calls", adminCallsRouter);
  app.use("/api/admin/storage", adminStorageRouter);
  app.use("/api/admin/users", adminTwoStepRouter);
  app.use("/api/calls", callsRouter);
  app.use("/api", serverBackupRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/app", publicReleasesRouter);
  app.use("/api/chat", chatRouter);
  app.use("/api/c", cloudChatsRouter);
  app.use("/api/c", cloudStoriesRouter);
  app.use("/api/c", wallsRouter);
  app.use("/api/live", liveRouter);
  app.use("/api/sessions", sessionsRouter);
  app.use("/api/push", pushRouter);
  app.use("/api/account/privacy", privacyRouter);
  app.use("/api/account", accountRouter);
  app.use("/api", presenceRouter);
  app.use("/api", socialRouter);

  if (config.webDist) mountWebApp(app, config.webDist);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
