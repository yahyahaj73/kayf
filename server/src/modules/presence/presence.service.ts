import { query, queryOne, transaction } from "../../db/pool";
import { badRequest, forbidden } from "../../lib/http-error";
import { isOnline, notify } from "../chat/chat.realtime";
import { areFriends } from "../social/social.service";

/**
 * «متصل الآن / آخر ظهور» with Telegram's rules:
 * - Each user chooses who sees it: friends or nobody, plus exceptions
 *   ("always show to" / "never show to").
 * - Reciprocal: if you hide yours from someone, you only see an approximate
 *   status for them (recently / within a week / within a month / long ago).
 */
export type LastSeenMode = "friends" | "nobody";
export type Approx = "recently" | "week" | "month" | "long";

interface Rules {
  mode: LastSeenMode;
  exceptions: Map<string, "always" | "never">;
}

async function rulesOf(userId: string): Promise<Rules> {
  const s = await queryOne<{ last_seen: LastSeenMode }>(
    "SELECT last_seen FROM privacy_settings WHERE user_id = $1",
    [userId],
  );
  const ex = await query<{ other_id: string; kind: "always" | "never" }>(
    "SELECT other_id, kind FROM privacy_exceptions WHERE user_id = $1",
    [userId],
  );
  return {
    mode: s?.last_seen ?? "friends",
    exceptions: new Map(ex.map((e) => [e.other_id, e.kind])),
  };
}

/** Does `owner` share their last seen with `viewer`? */
function shares(r: Rules, viewer: string) {
  const e = r.exceptions.get(viewer);
  return r.mode === "friends" ? e !== "never" : e === "always";
}

function approx(lastSeen: Date | null, onlineNow: boolean): Approx {
  if (onlineNow) return "recently";
  if (!lastSeen) return "long";
  const days = (Date.now() - lastSeen.getTime()) / 86_400_000;
  if (days <= 3) return "recently";
  if (days <= 7) return "week";
  if (days <= 30) return "month";
  return "long";
}

export async function presenceOf(viewer: string, ids: string[]) {
  const mine = await rulesOf(viewer);
  const out: {
    userId: string;
    online?: boolean;
    lastSeen?: string | null;
    approx?: Approx;
  }[] = [];
  for (const id of ids.slice(0, 50)) {
    if (!(await areFriends(viewer, id))) continue;
    const u = await queryOne<{ last_seen_at: Date | null }>(
      "SELECT last_seen_at FROM users WHERE id = $1",
      [id],
    );
    const onlineNow = isOnline(id);
    const theirs = await rulesOf(id);
    if (shares(theirs, viewer) && shares(mine, id)) {
      out.push({
        userId: id,
        online: onlineNow,
        lastSeen: onlineNow ? null : (u?.last_seen_at?.toISOString() ?? null),
      });
    } else {
      out.push({
        userId: id,
        approx: approx(u?.last_seen_at ?? null, onlineNow),
      });
    }
  }
  return { presence: out };
}

/** Tell online friends to refresh someone's status (they ask again and get only what they may see). */
export async function announce(userId: string, isOnlineNow: boolean) {
  if (!isOnlineNow)
    await query("UPDATE users SET last_seen_at = now() WHERE id = $1", [
      userId,
    ]).catch(() => undefined);
  const friends = await query<{ id: string }>(
    `SELECT CASE WHEN user_a = $1 THEN user_b ELSE user_a END AS id FROM friendships WHERE user_a = $1 OR user_b = $1`,
    [userId],
  ).catch(() => []);
  for (const f of friends) notify(f.id, { type: "presence", user: userId });
}

// ---------- settings ----------

export async function getPrivacy(userId: string) {
  const r = await rulesOf(userId);
  const people = await query<{
    id: string;
    username: string;
    display_name: string;
  }>(
    "SELECT id, username, display_name FROM users WHERE id = ANY($1::uuid[])",
    [[...r.exceptions.keys()]],
  );
  const dto = (kind: "always" | "never") =>
    people
      .filter((p) => r.exceptions.get(p.id) === kind)
      .map((p) => ({
        id: p.id,
        username: p.username,
        displayName: p.display_name,
      }));
  return {
    lastSeen: { mode: r.mode, always: dto("always"), never: dto("never") },
  };
}

export async function setLastSeenPrivacy(
  userId: string,
  mode: LastSeenMode,
  always: string[],
  never: string[],
) {
  if (always.some((id) => never.includes(id)))
    throw badRequest("EXCEPTION_CONFLICT");
  for (const id of [...always, ...never]) {
    if (!(await areFriends(userId, id))) throw forbidden("NOT_FRIENDS");
  }
  await transaction(async (db) => {
    await db.query(
      `INSERT INTO privacy_settings (user_id, last_seen) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET last_seen = $2`,
      [userId, mode],
    );
    await db.query("DELETE FROM privacy_exceptions WHERE user_id = $1", [
      userId,
    ]);
    for (const id of always) {
      await db.query(
        "INSERT INTO privacy_exceptions (user_id, other_id, kind) VALUES ($1, $2, $3)",
        [userId, id, "always"],
      );
    }
    for (const id of never) {
      await db.query(
        "INSERT INTO privacy_exceptions (user_id, other_id, kind) VALUES ($1, $2, $3)",
        [userId, id, "never"],
      );
    }
  });
  void announce(userId, isOnline(userId));
  return getPrivacy(userId);
}
