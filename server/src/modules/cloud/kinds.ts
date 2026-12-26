import { z } from "zod";
import { queryOne } from "../../db/pool";
import { badRequest } from "../../lib/http-error";
import { uuidSchema } from "../../lib/validate";
import { emojiRef, isWithdrawn } from "../stickers/catalog";
import { areFriends } from "../social/social.service";

/** What a message can carry besides text and files. */

export interface Contact {
  name: string;
  phone?: string;
  /** An account here. */
  userId?: string;
  username?: string;
}
export interface Place {
  lat: number;
  lng: number;
  /** Metres. */
  acc?: number;
  live?: {
    until: number;
    /** When it last moved. */
    at: number;
    /** Over: the position is gone (lat / lng are 0). */
    ended?: boolean;
  };
}
export interface Checklist {
  title: string;
  items: { id: string; text: string; done: boolean }[];
}
export interface Sticker {
  id: string;
  pack: string;
  emoji: string;
  kind: "static" | "animated" | "video";
  width: number;
  height: number;
}

/** An emoji of the owner's packs inside the words: `l` characters from `o` are its plain form. */
export interface TextEmoji {
  o: number;
  l: number;
  id: string;
}
export const textEmojis = z
  .array(
    z.object({
      o: z.number().int().min(0).max(8000),
      l: z.number().int().min(1).max(32),
      id: uuidSchema,
    }),
  )
  .max(200)
  .optional();

/** In order, inside the text, not over each other, and really ours; null = none. */
export function checkEmojis(
  text: string,
  list: TextEmoji[] | undefined,
): TextEmoji[] | undefined {
  if (!list?.length) return undefined;
  let end = 0;
  const ok = [...list]
    .sort((a, b) => a.o - b.o)
    .filter((e) => {
      if (e.o < end || e.o + e.l > text.length || !emojiRef(e.id)) return false;
      end = e.o + e.l;
      return true;
    });
  return ok.length ? ok : undefined;
}

export const LIVE_MINUTES = [15, 60, 480];
export const MAX_ITEMS = 50;
const line = (max: number) => z.string().trim().min(1).max(max);
export const latitude = z.number().min(-90).max(90);
export const longitude = z.number().min(-180).max(180);
export const accuracy = z.number().min(0).max(100_000).optional();

export const kindInputs = {
  contact: z
    .union([
      z.object({
        name: line(80),
        phone: z.string().regex(/^\+?[0-9*#() -]{3,30}$/),
      }),
      z.object({ userId: uuidSchema }),
    ])
    .optional(),
  place: z
    .object({
      lat: latitude,
      lng: longitude,
      acc: accuracy,
      /** «موقع مباشر» for this many minutes. */
      minutes: z
        .number()
        .refine((m) => LIVE_MINUTES.includes(m))
        .optional(),
    })
    .optional(),
  list: z
    .object({
      title: line(100),
      items: z.array(line(200)).min(1).max(MAX_ITEMS),
    })
    .optional(),
  sticker: uuidSchema.optional(),
};
export interface KindInput {
  contact?: { name: string; phone: string } | { userId: string };
  place?: { lat: number; lng: number; acc?: number; minutes?: number };
  list?: { title: string; items: string[] };
  sticker?: string;
}

export interface KindBody {
  contact?: Contact;
  place?: Place;
  list?: Checklist;
  sticker?: Sticker;
}

/**
 * The stored form. `text` is what app versions that don't know the kind show.
 * Null when the message is plain text or a file.
 */
export async function buildKind(
  me: string,
  i: KindInput,
): Promise<{ kind: string; body: KindBody & { text: string } } | null> {
  if (i.contact) {
    if ("phone" in i.contact)
      return {
        kind: "contact",
        body: {
          text: `👤 ${i.contact.name}\n${i.contact.phone}`,
          contact: { name: i.contact.name, phone: i.contact.phone },
        },
      };
    const { userId } = i.contact;
    if (userId !== me && !(await areFriends(me, userId)))
      throw badRequest("NOT_FRIENDS");
    const u = await queryOne<{ display_name: string; username: string }>(
      "SELECT display_name, username FROM users WHERE id = $1 AND status = 'active'",
      [userId],
    );
    if (!u) throw badRequest("USER_NOT_FOUND");
    return {
      kind: "contact",
      body: {
        text: `👤 ${u.display_name}\n@${u.username}`,
        contact: { name: u.display_name, userId, username: u.username },
      },
    };
  }
  if (i.place) {
    const { minutes, ...at } = i.place;
    const now = Date.now();
    return {
      kind: "place",
      body: {
        text: minutes ? "📍 موقع مباشر" : "📍 موقع",
        place: {
          ...at,
          ...(minutes
            ? { live: { until: now + minutes * 60_000, at: now } }
            : {}),
        },
      },
    };
  }
  if (i.list)
    return {
      kind: "list",
      body: {
        text: `☑️ ${i.list.title}\n${i.list.items.map((t) => `▫️ ${t}`).join("\n")}`,
        list: {
          title: i.list.title,
          items: i.list.items.map((text, n) => ({
            id: String(n + 1),
            text,
            done: false,
          })),
        },
      },
    };
  if (i.sticker) {
    const s = await queryOne<Sticker>(
      "SELECT id, pack, emoji, kind, width, height FROM stickers WHERE id = $1",
      [i.sticker],
    );
    if (!s || isWithdrawn(s.id)) throw badRequest("STICKER_NOT_FOUND");
    return { kind: "sticker", body: { text: s.emoji, sticker: s } };
  }
  return null;
}
