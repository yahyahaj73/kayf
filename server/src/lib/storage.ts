import { config } from "../config";
import { queryOne } from "../db/pool";
import { HttpError } from "./http-error";

/** Above this share of the space nothing big is accepted: a full database would stop everything. */
const FULL = 0.93;
let last = { at: 0, bytes: 0 };

/** Refuses a new file when the database has no room for it (checked again every 20 s). */
export async function assertRoom(bytes: number) {
  if (Date.now() - last.at > 20_000) {
    const r = await queryOne<{ n: string }>(
      "SELECT pg_database_size(current_database()) AS n",
    );
    last = { at: Date.now(), bytes: Number(r?.n ?? 0) };
  }
  if (last.bytes + bytes > config.storageLimitBytes * FULL)
    throw new HttpError(413, "STORAGE_FULL");
  last.bytes += bytes; // counted at once, so many small requests can't slip through
}
