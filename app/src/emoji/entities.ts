/** «الإيموجي المميز» inside the words: `l` characters from `o` are its plain form. */
export interface TextEmoji {
  o: number;
  l: number;
  id: string;
  kind: 'static' | 'animated' | 'video';
  pack?: string;
  /** Takes the colour of the text. */
  tint?: boolean;
}

/** One of the owner's emoji on its own (a reaction, a badge). */
export interface EmojiRef {
  id: string;
  kind: TextEmoji['kind'];
  emoji: string;
  pack?: string;
  tint?: boolean;
}

export interface Draft {
  text: string;
  emojis: TextEmoji[];
}
export const EMPTY: Draft = { text: '', emojis: [] };

/** The keyboard changed the words: emoji before and after the change stay, a touched one is gone. */
export function retype(d: Draft, text: string): Draft {
  if (!d.emojis.length || text === d.text) return { ...d, text };
  const most = Math.min(d.text.length, text.length);
  let head = 0;
  while (head < most && d.text[head] === text[head]) head++;
  let tail = 0;
  while (tail < most - head && d.text[d.text.length - 1 - tail] === text[text.length - 1 - tail]) tail++;
  const from = d.text.length - tail;
  const by = text.length - d.text.length;
  return {
    text,
    emojis: d.emojis.flatMap((e) => (e.o + e.l <= head ? [e] : e.o >= from ? [{ ...e, o: e.o + by }] : [])),
  };
}

/** Puts an emoji where the cursor is. */
export function insert(d: Draft, at: number, plain: string, ref?: EmojiRef): Draft {
  const pos = Math.max(0, Math.min(at, d.text.length));
  const text = d.text.slice(0, pos) + plain + d.text.slice(pos);
  const emojis = d.emojis.map((e) => (e.o >= pos ? { ...e, o: e.o + plain.length } : e));
  if (ref) emojis.push({ o: pos, l: plain.length, id: ref.id, kind: ref.kind, pack: ref.pack, tint: ref.tint });
  return { text, emojis: emojis.sort((a, b) => a.o - b.o) };
}

/** ⌫: the emoji or letter before the cursor. Says where the cursor is after it. */
export function erase(d: Draft, at: number): { draft: Draft; at: number } {
  const pos = Math.max(0, Math.min(at, d.text.length));
  if (!pos) return { draft: d, at: 0 };
  const own = d.emojis.find((e) => e.o + e.l === pos);
  const start = own ? own.o : pos - lastLetter(d.text.slice(0, pos));
  const text = d.text.slice(0, start) + d.text.slice(pos);
  const emojis = d.emojis.filter((e) => e !== own).map((e) => (e.o >= pos ? { ...e, o: e.o - (pos - start) } : e));
  return { draft: { text, emojis }, at: start };
}

/** Without the spaces around it, at most `max` characters. */
export function clean(d: Draft, max: number): Draft {
  const lead = d.text.length - d.text.trimStart().length;
  const text = d.text.trim().slice(0, max);
  return {
    text,
    emojis: d.emojis.map((e) => ({ ...e, o: e.o - lead })).filter((e) => e.o >= 0 && e.o + e.l <= text.length),
  };
}

export type Piece = string | TextEmoji;
/** The words with the emoji between them. */
export function pieces(text: string, emojis: TextEmoji[] | undefined): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const e of emojis ?? []) {
    if (e.o < at || e.o + e.l > text.length) continue;
    if (e.o > at) out.push(text.slice(at, e.o));
    out.push(e);
    at = e.o + e.l;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

const ONE =
  '(?:\\p{Regional_Indicator}{2}|[0-9#*]\\uFE0F?\\u20E3|\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?)*)';
// Built while running: an engine without these rules only loses the big size.
const rule = (source: string) => {
  try {
    return new RegExp(source, 'u');
  } catch {
    return null;
  }
};
const LAST = rule(`${ONE}$`);
const ALL = rule(`^(?:${ONE}\\s*){1,3}$`);
const EACH = rule(ONE);

function lastLetter(s: string) {
  const m = LAST?.exec(s);
  if (m) return m[0].length;
  const c = s.charCodeAt(s.length - 1);
  return c >= 0xdc00 && c <= 0xdfff && s.length > 1 ? 2 : 1;
}

/** One to three emoji and nothing else: how many (they show big). */
export function onlyEmoji(text: string): 0 | 1 | 2 | 3 {
  if (!text || text.length > 60 || !ALL?.test(text.trim())) return 0;
  let n = 0;
  let rest = text;
  for (let m = EACH!.exec(rest); m; m = EACH!.exec(rest)) {
    n++;
    rest = rest.slice(m.index + m[0].length);
  }
  return Math.min(3, n) as 0 | 1 | 2 | 3;
}
