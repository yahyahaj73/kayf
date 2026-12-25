import { createHash, randomInt } from "crypto";
import { query, queryOne } from "../../db/pool";
import { ClientInfo } from "../../lib/client-info";

/**
 * Reference numbers (8 digits) for the administration only: one per account and
 * device, the same after signing out or reinstalling on that phone. No other
 * answer of the server ever carries them, not even to the person themself.
 */
const EVERY_MS = 10 * 60_000;
const MAX_PER_USER = 100;
const seen = new Map<string, number>();

/** On API use, at most every ten minutes for one phone. */
export function noteDevice(userId: string, info: ClientInfo) {
  if (!info.deviceId) return;
  const device = createHash("sha256").update(info.deviceId).digest();
  const key = userId + device.toString("base64");
  if (Date.now() - (seen.get(key) ?? 0) < EVERY_MS) return;
  if (seen.size > 5000) seen.clear();
  seen.set(key, Date.now());
  void save(userId, device, info).catch(() => seen.delete(key));
}

async function save(userId: string, device: Buffer, info: ClientInfo) {
  const known = await query(
    `UPDATE device_refs d SET last_at = now(), device_name = COALESCE($3, device_name),
            platform = COALESCE($4, platform), username = u.username
       FROM users u WHERE d.user_id = $1 AND d.device = $2 AND u.id = $1 RETURNING ref`,
    [userId, device, info.deviceName ?? null, info.platform ?? null],
  );
  if (known.length) return;
  for (let i = 0; i < 20; i += 1) {
    const made = await query(
      `INSERT INTO device_refs (ref, user_id, device, username, device_name, platform)
       SELECT $1, u.id, $3, u.username, $4, $5 FROM users u
        WHERE u.id = $2 AND (SELECT count(*) FROM device_refs WHERE user_id = $2) < $6
       ON CONFLICT DO NOTHING RETURNING ref`,
      [
        randomInt(10_000_000, 100_000_000),
        userId,
        device,
        info.deviceName ?? null,
        info.platform ?? null,
        MAX_PER_USER,
      ],
    );
    if (made.length) return;
    if (
      await queryOne(
        "SELECT 1 FROM device_refs WHERE user_id = $1 AND device = $2",
        [userId, device],
      )
    )
      return;
  }
}

interface RefRow {
  ref: number;
  user_id: string;
  username: string;
  device_name: string | null;
  platform: string | null;
  first_at: Date;
  last_at: Date;
}
const dto = (r: RefRow) => ({
  ref: r.ref,
  name: r.device_name,
  platform: r.platform,
  firstAt: r.first_at,
  lastAt: r.last_at,
});

/** Each account's devices, the last used first. */
export async function refsOf(ids: string[]) {
  const rows = await query<RefRow>(
    "SELECT * FROM device_refs WHERE user_id = ANY ($1::uuid[]) ORDER BY last_at DESC",
    [ids],
  );
  const by = new Map<string, ReturnType<typeof dto>[]>();
  for (const r of rows)
    by.set(r.user_id, [...(by.get(r.user_id) ?? []), dto(r)]);
  return by;
}

export async function findRef(ref: number) {
  const r = await queryOne<RefRow & { exists: boolean }>(
    `SELECT d.*, EXISTS (SELECT 1 FROM users u WHERE u.id = d.user_id) AS exists
       FROM device_refs d WHERE d.ref = $1`,
    [ref],
  );
  return r
    ? { ...dto(r), userId: r.user_id, username: r.username, deleted: !r.exists }
    : null;
}
