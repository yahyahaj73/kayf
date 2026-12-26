import { createApp } from "./app";
import { bootstrapOwner } from "./bootstrap";
import { config } from "./config";
import { pool } from "./db/pool";
import { attachRealtime, onPresenceChange } from "./modules/chat/chat.realtime";
import { announce } from "./modules/presence/presence.service";
import { purgeOld, typing } from "./modules/chat/chat.service";
import { loadCatalog } from "./modules/stickers/catalog";
import { purgeStories } from "./modules/stories/stories.routes";
import { purgeExpired } from "./modules/cloud/chats.service";
import { purgeUnusedFiles } from "./modules/cloud/file-refs";
import { purgeUnfinishedFiles } from "./modules/cloud/files.routes";

async function start() {
  await bootstrapOwner();
  await loadCatalog();
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`Kayf API listening on :${config.port} (${config.env})`);
  });
  attachRealtime(server, typing);
  onPresenceChange(
    (userId, isOnline) =>
      void announce(userId, isOnline).catch(() => undefined),
  );
  // Ciphertext nobody picked up for 30 days is deleted (hourly check).
  const purge = () =>
    Promise.all([
      purgeOld(),
      purgeStories(),
      purgeUnfinishedFiles(),
      purgeUnusedFiles(),
    ]).catch((e) =>
      console.error("purge failed:", e instanceof Error ? e.message : e),
    );
  void purge();
  setInterval(purge, 60 * 60_000).unref();
  // «مؤقت المحادثة»: expired messages are deleted every minute.
  setInterval(() => void purgeExpired().catch(() => undefined), 60_000).unref();
  return server;
}

const serverPromise = start().catch((err) => {
  console.error("Failed to start:", err instanceof Error ? err.message : err);
  process.exit(1);
});

// A forgotten rejection is logged; it must not take everyone offline.
process.on("unhandledRejection", (e) =>
  console.error("unhandled rejection:", e instanceof Error ? e.message : e),
);

// Graceful shutdown: finish in-flight requests, then close the DB pool.
function shutdown(signal: string) {
  console.log(`${signal} received, shutting down…`);
  serverPromise.then((server) =>
    server?.close(() => {
      pool.end().finally(() => process.exit(0));
    }),
  );
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
