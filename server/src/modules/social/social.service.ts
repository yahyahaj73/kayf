import { canSeePhotos, profileFields } from "../profile/profile.service";
import { PoolClient } from "pg";
import { query, queryOne, transaction } from "../../db/pool";
import { badRequest, notFound } from "../../lib/http-error";
import { toPublicDto } from "../users/user.model";
import { notify } from "../chat/chat.realtime";

/** Live nudge so both apps reload friends / requests (no content). */
// Sent just after the transaction commits, so the reload sees the change.
const friendsChanged = (...users: string[]) =>
  setTimeout(() => users.forEach((u) => notify(u, { type: "friends" })), 250);

type Relation = "none" | "friend" | "outgoing" | "incoming" | "blocked";

interface PublicUserRow {
  id: string;
  username: string;
  display_name: string;
}

const orderedPair = (a: string, b: string): [string, string] =>
  a < b ? [a, b] : [b, a];

export async function areFriends(a: string, b: string): Promise<boolean> {
  const [x, y] = orderedPair(a, b);
  return !!(await queryOne(
    "SELECT 1 FROM friendships WHERE user_a = $1 AND user_b = $2",
    [x, y],
  ));
}

export async function isBlockedEitherWay(
  a: string,
  b: string,
): Promise<{ byMe: boolean; byThem: boolean }> {
  const rows = await query<{ blocker_id: string }>(
    `SELECT blocker_id FROM blocks
      WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)`,
    [a, b],
  );
  return {
    byMe: rows.some((r) => r.blocker_id === a),
    byThem: rows.some((r) => r.blocker_id === b),
  };
}

async function relationTo(me: string, other: string): Promise<Relation> {
  const blocks = await isBlockedEitherWay(me, other);
  if (blocks.byMe) return "blocked";
  if (await areFriends(me, other)) return "friend";

  const req = await queryOne<{ from_user_id: string; status: string }>(
    `SELECT from_user_id, status FROM friend_requests
      WHERE (from_user_id = $1 AND to_user_id = $2) OR (from_user_id = $2 AND to_user_id = $1)
      ORDER BY created_at DESC LIMIT 1`,
    [me, other],
  );
  // A declined request still looks "pending" to the sender — rejection is silent.
  if (req?.from_user_id === me && req.status !== "accepted") return "outgoing";
  if (req?.from_user_id === other && req.status === "pending")
    return "incoming";
  return "none";
}

/**
 * Exact-match search only. There is no way to list or browse users: you must
 * already know someone's exact username to find them.
 */
export async function searchExact(me: string, username: string) {
  const user = await queryOne<PublicUserRow>(
    `SELECT id, username, display_name FROM users
      WHERE username = $1 AND status = 'active' AND id <> $2`,
    [username, me],
  );
  if (!user) return null;
  const p = await queryOne<{
    id: string;
    photo_visibility: "everyone" | "friends" | "nobody";
    profile_color: string | null;
    avatar_v: number | null;
    cover_v: number | null;
  }>(
    "SELECT id, photo_visibility, profile_color, avatar_v, cover_v FROM users WHERE id = $1",
    [user.id],
  );
  return {
    ...toPublicDto(user),
    relation: await relationTo(me, user.id),
    ...profileFields(p!, await canSeePhotos(me, p!)),
  };
}

async function getActiveUser(id: string): Promise<PublicUserRow> {
  const user = await queryOne<PublicUserRow>(
    "SELECT id, username, display_name FROM users WHERE id = $1 AND status = 'active'",
    [id],
  );
  if (!user) throw notFound("USER_NOT_FOUND");
  return user;
}

async function makeFriends(db: PoolClient, a: string, b: string) {
  const [x, y] = orderedPair(a, b);
  await db.query(
    "INSERT INTO friendships (user_a, user_b) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [x, y],
  );
}

export type FriendEvent = { kind: "request" | "accepted"; to: string };
type RequestResult = {
  relation: "friend" | "outgoing" | "none";
  event?: FriendEvent;
};

export async function sendRequest(
  me: string,
  targetId: string,
): Promise<RequestResult> {
  if (me === targetId) throw badRequest("CANNOT_ADD_SELF");
  await getActiveUser(targetId);

  const blocks = await isBlockedEitherWay(me, targetId);
  if (blocks.byMe) throw badRequest("USER_BLOCKED_BY_YOU");
  // If they blocked me, pretend it worked. The blocker is never revealed.
  if (blocks.byThem) return { relation: "outgoing" as const };

  if (await areFriends(me, targetId)) return { relation: "friend" as const };

  return transaction(async (db) => {
    // If they already asked me, accepting is the natural result.
    const reverse = await db.query<{ id: string }>(
      `SELECT id FROM friend_requests
        WHERE from_user_id = $1 AND to_user_id = $2 AND status = 'pending' FOR UPDATE`,
      [targetId, me],
    );
    if (reverse.rows[0]) {
      await db.query(
        "UPDATE friend_requests SET status = 'accepted', responded_at = now() WHERE id = $1",
        [reverse.rows[0].id],
      );
      await makeFriends(db, me, targetId);
      friendsChanged(me, targetId);
      return {
        relation: "friend" as const,
        event: { kind: "accepted" as const, to: targetId },
      };
    }

    // One request per direction. Re-sending after a silent decline does nothing.
    const sent = await db.query(
      `INSERT INTO friend_requests (from_user_id, to_user_id)
       VALUES ($1, $2)
       ON CONFLICT (from_user_id, to_user_id) DO UPDATE
         SET status = 'pending', created_at = now(), responded_at = NULL
         WHERE friend_requests.status = 'accepted'`, // only revived after an unfriend
      [me, targetId],
    );
    if (!sent.rowCount) return { relation: "outgoing" as const };
    friendsChanged(targetId);
    return {
      relation: "outgoing" as const,
      event: { kind: "request" as const, to: targetId },
    };
  });
}

export async function listRequests(me: string) {
  const incoming = await query<
    PublicUserRow & { request_id: string; created_at: Date }
  >(
    `SELECT fr.id AS request_id, fr.created_at, u.id, u.username, u.display_name
       FROM friend_requests fr
       JOIN users u ON u.id = fr.from_user_id AND u.status = 'active'
      WHERE fr.to_user_id = $1 AND fr.status = 'pending'
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = $1 AND b.blocked_id = u.id)
      ORDER BY fr.created_at DESC`,
    [me],
  );
  const outgoing = await query<
    PublicUserRow & { request_id: string; created_at: Date }
  >(
    `SELECT fr.id AS request_id, fr.created_at, u.id, u.username, u.display_name
       FROM friend_requests fr
       JOIN users u ON u.id = fr.to_user_id AND u.status = 'active'
      WHERE fr.from_user_id = $1 AND fr.status IN ('pending', 'declined')
      ORDER BY fr.created_at DESC`,
    [me],
  );
  const map = (
    r: PublicUserRow & { request_id: string; created_at: Date },
  ) => ({
    id: r.request_id,
    createdAt: r.created_at,
    user: toPublicDto(r),
  });
  return { incoming: incoming.map(map), outgoing: outgoing.map(map) };
}

export async function respond(
  me: string,
  requestId: string,
  accept: boolean,
): Promise<RequestResult> {
  return transaction(async (db) => {
    const res = await db.query<{ from_user_id: string }>(
      `SELECT from_user_id FROM friend_requests
        WHERE id = $1 AND to_user_id = $2 AND status = 'pending' FOR UPDATE`,
      [requestId, me],
    );
    const req = res.rows[0];
    if (!req) throw notFound("REQUEST_NOT_FOUND");

    await db.query(
      "UPDATE friend_requests SET status = $2, responded_at = now() WHERE id = $1",
      [requestId, accept ? "accepted" : "declined"],
    );
    if (!accept) return { relation: "none" as const }; // declines stay silent
    await makeFriends(db, me, req.from_user_id);
    friendsChanged(me, req.from_user_id);
    return {
      relation: "friend" as const,
      event: { kind: "accepted" as const, to: req.from_user_id },
    };
  });
}

export async function cancelRequest(me: string, requestId: string) {
  await query(
    "DELETE FROM friend_requests WHERE id = $1 AND from_user_id = $2 AND status IN ('pending', 'declined')",
    [requestId, me],
  );
}

export async function listFriends(me: string) {
  const rows = await query<
    PublicUserRow & {
      since: Date;
      bio: string | null;
      custom_name: string | null;
      photo_visibility: "everyone" | "friends" | "nobody" | "selected";
      photo_allowed: boolean;
      profile_color: string | null;
      avatar_v: number | null;
      cover_v: number | null;
      muted: boolean | null;
      mute_until: Date | null;
    }
  >(
    `SELECT u.id, u.username, u.display_name, u.bio, fn.name AS custom_name, f.created_at AS since,
            u.photo_visibility, u.profile_color, u.avatar_v, u.cover_v,
            EXISTS (SELECT 1 FROM privacy_allow pa WHERE pa.user_id = u.id AND pa.what = 'photo' AND pa.friend_id = $1) AS photo_allowed,
            (m.user_id IS NOT NULL AND (m.until IS NULL OR m.until > now())) AS muted, m.until AS mute_until
       FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END
       LEFT JOIN friend_names fn ON fn.owner_id = $1 AND fn.friend_id = u.id
       LEFT JOIN chat_mutes m ON m.user_id = $1 AND m.friend_id = u.id
      WHERE (f.user_a = $1 OR f.user_b = $1) AND u.status = 'active'
      ORDER BY COALESCE(fn.name, u.display_name)`,
    [me],
  );
  return rows.map((r) => ({
    ...toPublicDto(r),
    // The name I gave this friend replaces theirs everywhere on my side.
    displayName: r.custom_name ?? r.display_name,
    realName: r.display_name,
    customName: r.custom_name,
    bio: r.bio ?? "",
    since: r.since,
    // Friends see the photo unless «لا أحد», or «أشخاص أختارهم» without me on the list.
    ...profileFields(r, r.photo_visibility === "selected" ? r.photo_allowed : r.photo_visibility !== "nobody"),
    // «كتم»: "always", an ISO time, or null (not muted).
    mutedUntil: r.muted
      ? r.mute_until
        ? r.mute_until.toISOString()
        : "always"
      : null,
  }));
}

/** «كتم» a friend until a time (null = always); `undefined` unmutes. */
export async function setMute(
  me: string,
  friendId: string,
  until: Date | null | undefined,
) {
  if (!(await areFriends(me, friendId))) throw notFound("NOT_FRIENDS");
  if (until === undefined) {
    await query(
      "DELETE FROM chat_mutes WHERE user_id = $1 AND friend_id = $2",
      [me, friendId],
    );
    return null;
  }
  await query(
    `INSERT INTO chat_mutes (user_id, friend_id, until) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, friend_id) DO UPDATE SET until = EXCLUDED.until`,
    [me, friendId, until],
  );
  return until ? until.toISOString() : "always";
}

/** Whether `me` muted `friendId` right now (push skips it). */
export async function isMuted(me: string, friendId: string) {
  const r = await queryOne<{ x: number }>(
    "SELECT 1 AS x FROM chat_mutes WHERE user_id = $1 AND friend_id = $2 AND (until IS NULL OR until > now())",
    [me, friendId],
  );
  return !!r;
}

/** Friends who deleted their account: name only, for the old chats on my phone. */
export async function listDeletedFriends(me: string) {
  const rows = await query<{
    id: string;
    display_name: string;
    custom_name: string | null;
  }>(
    `SELECT d.id, d.display_name, fn.name AS custom_name
       FROM deleted_accounts d
       LEFT JOIN friend_names fn ON fn.owner_id = $1 AND fn.friend_id = d.id
      WHERE $1 = ANY (d.friend_ids)`,
    [me],
  );
  return rows.map((r) => ({
    id: r.id,
    displayName: r.custom_name ?? r.display_name,
  }));
}

/** Rename a friend for myself only (like Telegram's contact name). Null = their own name again. */
export async function setFriendName(
  me: string,
  friendId: string,
  name: string | null,
) {
  if (!(await areFriends(me, friendId))) throw notFound("NOT_FRIENDS");
  if (name) {
    await query(
      `INSERT INTO friend_names (owner_id, friend_id, name) VALUES ($1, $2, $3)
       ON CONFLICT (owner_id, friend_id) DO UPDATE SET name = $3`,
      [me, friendId, name],
    );
  } else {
    await query(
      "DELETE FROM friend_names WHERE owner_id = $1 AND friend_id = $2",
      [me, friendId],
    );
  }
}

/** How `who` appears to `viewer` (their own name for this friend, else the real name). */
export async function nameFor(
  viewer: string,
  who: string,
): Promise<string | null> {
  const row = await queryOne<{ name: string }>(
    `SELECT COALESCE(fn.name, u.display_name) AS name FROM users u
       LEFT JOIN friend_names fn ON fn.owner_id = $1 AND fn.friend_id = u.id
      WHERE u.id = $2`,
    [viewer, who],
  );
  return row?.name ?? null;
}

export async function unfriend(me: string, otherId: string) {
  const [x, y] = orderedPair(me, otherId);
  await query("DELETE FROM friendships WHERE user_a = $1 AND user_b = $2", [
    x,
    y,
  ]);
  friendsChanged(me, otherId);
}

export async function block(me: string, otherId: string) {
  if (me === otherId) throw badRequest("CANNOT_BLOCK_SELF");
  await getActiveUser(otherId);
  await transaction(async (db) => {
    await db.query(
      "INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [me, otherId],
    );
    const [x, y] = orderedPair(me, otherId);
    await db.query(
      "DELETE FROM friendships WHERE user_a = $1 AND user_b = $2",
      [x, y],
    );
    // Drop pending requests both ways.
    await db.query(
      `DELETE FROM friend_requests
        WHERE ((from_user_id = $1 AND to_user_id = $2) OR (from_user_id = $2 AND to_user_id = $1))
          AND status <> 'accepted'`,
      [me, otherId],
    );
  });
}

export async function unblock(me: string, otherId: string) {
  await query("DELETE FROM blocks WHERE blocker_id = $1 AND blocked_id = $2", [
    me,
    otherId,
  ]);
}

export async function listBlocked(me: string) {
  const rows = await query<PublicUserRow>(
    `SELECT u.id, u.username, u.display_name
       FROM blocks b JOIN users u ON u.id = b.blocked_id
      WHERE b.blocker_id = $1 ORDER BY b.created_at DESC`,
    [me],
  );
  return rows.map(toPublicDto);
}
