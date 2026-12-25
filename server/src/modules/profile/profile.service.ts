import { query, queryOne, transaction } from "../../db/pool";
import { badRequest, notFound } from "../../lib/http-error";
import { areFriends, isBlockedEitherWay } from "../social/social.service";

export type PhotoKind = "avatar" | "cover";
export type Visibility = "everyone" | "friends" | "nobody" | "selected";

/** 2 MB is plenty for a compressed 1080 px photo / 1600 px cover. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** Only real JPEG / PNG / WebP files (checked by their first bytes). */
export function imageMime(b: Buffer): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return "image/jpeg";
  if (
    b.length > 8 &&
    b
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return "image/png";
  if (
    b.length > 12 &&
    b.toString("latin1", 0, 4) === "RIFF" &&
    b.toString("latin1", 8, 12) === "WEBP"
  )
    return "image/webp";
  return null;
}

interface ProfileRow {
  id: string;
  photo_visibility: Visibility;
  profile_color: string | null;
  avatar_v: number | null;
  cover_v: number | null;
}

/**
 * Whether `viewer` may see `owner`'s photo and cover: always himself; nobody
 * else when «لا أحد»; friends when «أصدقائي»; every member when «الجميع».
 * Blocking either way hides them.
 */
export async function canSeePhotos(
  viewer: string,
  owner: ProfileRow | string,
): Promise<boolean> {
  const row =
    typeof owner === "string"
      ? await queryOne<ProfileRow>(
          "SELECT id, photo_visibility, profile_color, avatar_v, cover_v FROM users WHERE id = $1 AND status = 'active'",
          [owner],
        )
      : owner;
  if (!row) return false;
  if (row.id === viewer) return true;
  if (row.photo_visibility === "nobody") return false;
  const blocked = await isBlockedEitherWay(viewer, row.id);
  if (blocked.byMe || blocked.byThem) return false;
  if (row.photo_visibility === "everyone") return true;
  // «أشخاص أختارهم»: only friends on my list.
  if (row.photo_visibility === "selected")
    return (
      !!(await queryOne("SELECT 1 FROM privacy_allow WHERE user_id = $1 AND what = 'photo' AND friend_id = $2", [row.id, viewer])) &&
      areFriends(viewer, row.id)
    );
  return areFriends(viewer, row.id);
}

/**
 * The profile fields a viewer gets: colour always; photo / cover versions only
 * when allowed (`visibleToFriends` skips the lookup for a friends list).
 */
export function profileFields(
  r: {
    profile_color: string | null;
    avatar_v: number | null;
    cover_v: number | null;
    photo_visibility?: Visibility;
  },
  allowed: boolean,
) {
  return {
    color: r.profile_color,
    avatarV: allowed ? r.avatar_v : null,
    coverV: allowed ? r.cover_v : null,
  };
}

export async function setImage(userId: string, kind: PhotoKind, data: Buffer) {
  const mime = imageMime(data);
  if (!mime) throw badRequest("BAD_IMAGE");
  if (data.length > MAX_IMAGE_BYTES) throw badRequest("IMAGE_TOO_LARGE");
  const col = kind === "avatar" ? "avatar_v" : "cover_v";
  return transaction(async (db) => {
    await db.query(
      `INSERT INTO profile_images (user_id, kind, mime, data) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, kind) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data`,
      [userId, kind, mime, data],
    );
    const r = await db.query<{ v: number }>(
      `UPDATE users SET ${col} = COALESCE(${col}, 0) + 1 WHERE id = $1 RETURNING ${col} AS v`,
      [userId],
    );
    return r.rows[0]!.v;
  });
}

export async function removeImage(userId: string, kind: PhotoKind) {
  const col = kind === "avatar" ? "avatar_v" : "cover_v";
  await query("DELETE FROM profile_images WHERE user_id = $1 AND kind = $2", [
    userId,
    kind,
  ]);
  await query(`UPDATE users SET ${col} = NULL WHERE id = $1`, [userId]);
}

export async function getImage(
  viewer: string,
  ownerId: string,
  kind: PhotoKind,
) {
  if (!(await canSeePhotos(viewer, ownerId))) throw notFound("NO_PHOTO");
  const img = await queryOne<{ mime: string; data: Buffer }>(
    "SELECT mime, data FROM profile_images WHERE user_id = $1 AND kind = $2",
    [ownerId, kind],
  );
  if (!img) throw notFound("NO_PHOTO");
  return img;
}

export async function updateSettings(
  userId: string,
  s: { photoVisibility?: Visibility; color?: string | null },
) {
  if (s.photoVisibility)
    await query("UPDATE users SET photo_visibility = $2 WHERE id = $1", [
      userId,
      s.photoVisibility,
    ]);
  if (s.color !== undefined)
    await query("UPDATE users SET profile_color = $2 WHERE id = $1", [
      userId,
      s.color,
    ]);
}

/** A friend's (or my own) profile header: name colour + photo/cover when allowed. */
export async function profileOf(viewer: string, ownerId: string) {
  const row = await queryOne<ProfileRow>(
    "SELECT id, photo_visibility, profile_color, avatar_v, cover_v FROM users WHERE id = $1 AND status = 'active'",
    [ownerId],
  );
  if (!row) throw notFound("USER_NOT_FOUND");
  if (row.id !== viewer && !(await areFriends(viewer, row.id)))
    throw notFound("USER_NOT_FOUND");
  return { id: row.id, ...profileFields(row, await canSeePhotos(viewer, row)) };
}
