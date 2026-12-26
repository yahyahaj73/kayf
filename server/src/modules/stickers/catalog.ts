import { query } from "../../db/pool";

/**
 * What messages and profiles need to know about packs, kept in memory (one
 * server process): so every message can be tidied without asking the database.
 */
export interface EmojiRef {
  id: string;
  kind: "static" | "animated" | "video";
  emoji: string;
  pack: string;
  /** Takes the colour of the text. */
  tint?: true;
}
export interface Badge {
  /** The emoji the owner picked; without it: the app's own mark. */
  emoji?: EmojiRef;
}

/** Old messages carry the pack's Telegram name: never sent out again. */
let ownName = new Map<string, string>();
let emojis = new Map<string, EmojiRef>();
let withdrawn = new Set<string>();
let badges = new Map<string, Badge>();

export async function loadCatalog() {
  const packs = await query<{ name: string; source: string }>(
    "SELECT name, source FROM sticker_packs ORDER BY added_at",
  );
  const items = await query<{
    id: string;
    pack: string;
    kind: EmojiRef["kind"];
    emoji: string;
    tint: boolean;
    is_emoji: boolean;
    gone: boolean;
  }>(
    `SELECT s.id, s.pack, s.kind, s.emoji, s.tint, p.emoji AS is_emoji, p.withdrawn_at IS NOT NULL AS gone
       FROM stickers s JOIN sticker_packs p ON p.name = s.pack
      WHERE p.emoji OR p.withdrawn_at IS NOT NULL`,
  );
  ownName = new Map(packs.map((p) => [p.source, p.name]));
  withdrawn = new Set(items.filter((i) => i.gone).map((i) => i.id));
  emojis = new Map(
    items
      .filter((i) => i.is_emoji && !i.gone)
      .map((i) => [
        i.id,
        {
          id: i.id,
          pack: i.pack,
          kind: i.kind,
          emoji: i.emoji,
          ...(i.tint ? { tint: true as const } : {}),
        },
      ]),
  );
  const users = await query<{ id: string; badge_sticker: string | null }>(
    "SELECT id, badge_sticker FROM users WHERE verified",
  );
  badges = new Map(
    users.map((u) => {
      const emoji = u.badge_sticker ? emojis.get(u.badge_sticker) : undefined;
      return [u.id, emoji ? { emoji } : {}];
    }),
  );
}

export const packId = (name: string) => ownName.get(name) ?? name;
export const isWithdrawn = (stickerId: string) => withdrawn.has(stickerId);
export const withdrawnIds = () => [...withdrawn];
export const emojiRef = (id: string) => emojis.get(id);
/** «موثّق»: null for everybody else. */
export const badgeOf = (userId: string): Badge | null =>
  badges.get(userId) ?? null;

export const packTitle = (label: string) =>
  label ? `شات كيف · ${label}` : "شات كيف";
