import { z } from "zod";

/**
 * All configuration comes from environment variables and is validated once at
 * startup. The server refuses to start with missing or weak secrets.
 */
const EnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  CORS_ORIGINS: z.string().default(""),
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  ACCESS_TOKEN_TTL: z.string().default("15m"),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  // Login/register attempts allowed per IP per 15 minutes.
  AUTH_RATE_LIMIT: z.coerce.number().int().positive().default(10),
  // Hops of reverse proxies in front of the app (Render, nginx…), for real client IPs.
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  // Folder of the built web app (app/dist). When set, the server also serves the PWA.
  WEB_DIST: z.string().optional(),
  OWNER_USERNAME: z.string().optional(),
  OWNER_DISPLAY_NAME: z.string().optional(),
  // Only for hosts without a shell: creates the owner on first start if none exists.
  // Remove it from the environment after the first successful start.
  OWNER_PASSWORD: z.string().optional(),
  // Shared secret GitHub Actions uses to upload new APKs. It can only create
  // drafts; publishing always needs the owner. Unset = uploads disabled.
  CI_UPLOAD_TOKEN: z.string().min(32).optional().or(z.literal("")),
  // SHA-256 (hex, no colons) of the release signing certificate. Uploads signed
  // with any other key are rejected.
  RELEASE_SIGNER_SHA256: z
    .string()
    .regex(/^[0-9a-fA-F:]{64,95}$/)
    .default(
      "68:9C:37:8F:61:4D:42:C6:B9:B7:06:D6:B5:19:1D:15:97:20:4B:67:64:34:F7:72:F7:F1:3A:0A:8F:C2:24:8F",
    ),
  // Public half of the Ed25519 key CI signs updates with (hex, 32 bytes).
  // Public by design; the private key exists only in GitHub Secrets.
  UPDATE_SIGNING_PUBLIC_KEY: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .default(
      "5471ca9d49be6ff9748cfc6528d785e3d2ee0ed5316b708dfa4427fb07a065ef",
    ),
  // Android application id the signed update message names.
  APP_PACKAGE: z.string().default("com.kayfchat.app"),
  // Firebase service account (JSON) used to send Android notifications. Unset = no Android push.
  FIREBASE_SERVICE_ACCOUNT: z.string().optional(),
  // Contact for Web Push (Apple/Google may use it to reach us). Render sets RENDER_EXTERNAL_URL.
  RENDER_EXTERNAL_URL: z.string().optional(),
  // Tests only: write notifications to this file instead of sending them.
  PUSH_TEST_LOG: z.string().optional(),
  // Chats + media encryption at rest (base64, 32 bytes). Optional: derived from JWT_ACCESS_SECRET.
  MESSAGES_KEY: z.string().optional(),
  // Cloudflare Realtime TURN (calls). Without them calls use STUN only (direct).
  CLOUDFLARE_TURN_KEY_ID: z.string().optional(),
  CLOUDFLARE_TURN_API_TOKEN: z.string().optional(),
  CLOUDFLARE_SFU_APP_ID: z.string().max(200).optional(),
  CLOUDFLARE_SFU_APP_TOKEN: z.string().max(400).optional(),
  /** Only changed by the tests (a fake SFU on this machine). */
  CLOUDFLARE_SFU_BASE: z
    .string()
    .url()
    .default("https://rtc.live.cloudflare.com/v1"),
  // Server backups are encrypted to this key (P-256, base64, 65 bytes; not a secret). Unset = off.
  BACKUP_PUBLIC_KEY: z
    .string()
    .regex(/^B[A-Za-z0-9+/]{86}=$/)
    .optional()
    .or(z.literal("")),
  // «ملصقات» from Telegram links: a bot's token (it only reads public packs). Unset = off.
  TELEGRAM_BOT_TOKEN: z
    .string()
    .regex(/^\d{5,15}:[A-Za-z0-9_-]{30,60}$/)
    .optional()
    .or(z.literal("")),
  /** Only changed by the tests. */
  TELEGRAM_API_BASE: z.string().url().default("https://api.telegram.org"),
  // Map pictures ({z}/{x}/{y}); fetched by the server, so nobody else sees who looks where.
  MAP_TILE_URL: z
    .string()
    .default("https://tile.openstreetmap.org/{z}/{x}/{y}.png"),
  // Tests: a fake TURN server list instead of calling Cloudflare.
  TURN_TEST_FAKE: z.string().optional(),
  // Space of the database (the free Render plan: 1 GB). Set it higher on a bigger server.
  STORAGE_LIMIT_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(1024 * 1024 * 1024),
  // How many APK files to keep (besides the published one).
  RELEASE_FILES_KEPT: z.coerce.number().int().min(1).default(2),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:");
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

const env = parsed.data;

export const config = {
  env: env.NODE_ENV,
  isProd: env.NODE_ENV === "production",
  port: env.PORT,
  databaseUrl: env.DATABASE_URL,
  corsOrigins: env.CORS_ORIGINS.split(",")
    .map((o) => o.trim())
    .filter(Boolean),
  jwt: {
    accessSecret: env.JWT_ACCESS_SECRET,
    accessTtl: env.ACCESS_TOKEN_TTL,
  },
  refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
  trustProxy: env.TRUST_PROXY,
  webDist: env.WEB_DIST || undefined,
  owner: {
    username: env.OWNER_USERNAME || undefined,
    displayName: env.OWNER_DISPLAY_NAME || undefined,
    password: env.OWNER_PASSWORD || undefined,
  },
  telegram: {
    token: env.TELEGRAM_BOT_TOKEN || undefined,
    base: env.TELEGRAM_API_BASE,
  },
  mapTiles: env.MAP_TILE_URL,
  siteUrl: env.RENDER_EXTERNAL_URL || "https://kayf.invalid",
  storageLimitBytes: env.STORAGE_LIMIT_BYTES,
  authRateLimit: env.AUTH_RATE_LIMIT,
  push: {
    firebaseServiceAccount: env.FIREBASE_SERVICE_ACCOUNT || undefined,
    contact: env.RENDER_EXTERNAL_URL || "mailto:push@kayf.invalid",
    testLog: env.PUSH_TEST_LOG || undefined,
  },
  messagesKey: env.MESSAGES_KEY || undefined,
  backupPublicKey: env.BACKUP_PUBLIC_KEY || undefined,
  calls: {
    turnKeyId: env.CLOUDFLARE_TURN_KEY_ID || undefined,
    turnToken: env.CLOUDFLARE_TURN_API_TOKEN || undefined,
    // Group calls: Cloudflare Realtime SFU app.
    sfuAppId: env.CLOUDFLARE_SFU_APP_ID || undefined,
    sfuToken: env.CLOUDFLARE_SFU_APP_TOKEN || undefined,
    sfuBase: env.CLOUDFLARE_SFU_BASE,
    testFake: env.TURN_TEST_FAKE === "1",
    // The owner never pays: Cloudflare's free tier is 1,000 GB / month.
    warnBytes: 900 * 1e9,
    stopBytes: 950 * 1e9,
  },
  releases: {
    uploadToken: env.CI_UPLOAD_TOKEN || undefined,
    signerSha256: env.RELEASE_SIGNER_SHA256.replace(/:/g, "").toLowerCase(),
    filesKept: env.RELEASE_FILES_KEPT,
    updatePublicKeyHex: env.UPDATE_SIGNING_PUBLIC_KEY,
    appPackage: env.APP_PACKAGE,
    maxApkBytes: 80 * 1024 * 1024,
  },
  security: {
    maxFailedLogins: 5,
    lockMinutes: 15,
    tempPasswordHours: 24,
  },
} as const;
