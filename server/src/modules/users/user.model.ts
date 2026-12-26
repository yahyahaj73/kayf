import { badgeOf } from "../stickers/catalog";

/** Full row from the users table. Never send this to a client as-is. */
export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  first_name: string | null;
  last_name: string | null;
  bio: string | null;
  password_hash: string;
  role: "owner" | "member";
  status: "pending" | "active" | "rejected" | "suspended";
  must_change_password: boolean;
  temp_password_expires_at: Date | null;
  token_version: number;
  failed_login_count: number;
  locked_until: Date | null;
  created_at: Date;
  approved_at: Date | null;
  photo_visibility?: "everyone" | "friends" | "nobody" | "selected";
  second_password_hash?: string | null;
  second_password_hint?: string | null;
  calls_privacy?: "friends" | "selected";
  forward_privacy?: "none" | "name" | "link";
  default_timer_ms?: string | null;
  profile_color?: string | null;
  avatar_v?: number | null;
  cover_v?: number | null;
}

/** What the signed-in user sees about themselves. */
export function toSelfDto(u: UserRow) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    firstName: u.first_name ?? u.display_name,
    lastName: u.last_name ?? "",
    bio: u.bio ?? "",
    role: u.role,
    mustChangePassword: u.must_change_password,
    // Existing accounts pick a private login name once (it is never sent back).
    // Build 21-23 apps show a one-time chooser when this is true: never again.
    mustChooseLoginName: false,
    createdAt: u.created_at,
    // Profile: who sees my photo / cover, my colour, current image versions.
    photoVisibility: u.photo_visibility ?? "friends",
    color: u.profile_color ?? null,
    avatarV: u.avatar_v ?? null,
    coverV: u.cover_v ?? null,
    badge: badgeOf(u.id),
  };
}

/** What other users see. No role, no status, no dates. */
export function toPublicDto(
  u: Pick<UserRow, "id" | "username" | "display_name">,
) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    badge: badgeOf(u.id),
  };
}

/** What the owner sees in the control panel. No password, ever. */
export function toAdminDto(u: UserRow) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    role: u.role,
    status: u.status,
    createdAt: u.created_at,
    approvedAt: u.approved_at,
    badge: badgeOf(u.id),
    locked: !!u.locked_until && u.locked_until > new Date(),
  };
}
