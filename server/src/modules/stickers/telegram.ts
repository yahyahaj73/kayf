import { gunzipSync } from "zlib";
import { config } from "../../config";
import { HttpError, badRequest, notFound } from "../../lib/http-error";

/** Reads a public sticker pack from Telegram (Bot API). */

export interface Incoming {
  emoji: string;
  kind: "static" | "animated" | "video";
  width: number;
  height: number;
  data: Buffer;
  still: Buffer | null;
  /** One colour, painted like the text around it. */
  tint: boolean;
}

const MAX_STICKERS = 200;
const MAX_FILE = 512 * 1024;
const MAX_PACK = 40 * 1024 * 1024;
const MAX_LOTTIE = 4 * 1024 * 1024;

/** `t.me/addstickers/Name`, `t.me/addemoji/Name`, `tg://addstickers?set=Name` or just the name. */
export function packName(link: string): string | null {
  const s = link.trim();
  const m =
    /^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\/add(?:stickers|emoji)\/([A-Za-z0-9_]{1,64})\/?(?:\?.*)?$/i.exec(
      s,
    ) ??
    /^tg:\/\/add(?:stickers|emoji)\?set=([A-Za-z0-9_]{1,64})$/i.exec(s) ??
    /^([A-Za-z][A-Za-z0-9_]{0,63})$/.exec(s);
  return m?.[1] ?? null;
}

interface TgFile {
  file_id: string;
}
interface TgSticker extends TgFile {
  width: number;
  height: number;
  emoji?: string;
  is_animated: boolean;
  is_video: boolean;
  thumbnail?: TgFile;
  needs_repainting?: boolean;
}

const unavailable = () => new HttpError(502, "TELEGRAM_UNAVAILABLE");

/** Errors never carry the address: it holds the token. */
async function get(path: string): Promise<Response> {
  try {
    return await fetch(`${config.telegram.base}${path}`, {
      signal: AbortSignal.timeout(20_000),
      redirect: "error",
    });
  } catch {
    throw unavailable();
  }
}

async function call<T>(method: string, q: Record<string, string>): Promise<T> {
  const r = await get(
    `/bot${config.telegram.token}/${method}?${new URLSearchParams(q)}`,
  );
  const b = (await r.json().catch(() => null)) as {
    ok?: boolean;
    result?: T;
  } | null;
  if (b?.ok && b.result) return b.result;
  if (r.status === 400) throw notFound("PACK_NOT_FOUND");
  throw unavailable();
}

async function download(file: TgFile): Promise<Buffer> {
  const f = await call<{ file_path?: string; file_size?: number }>("getFile", {
    file_id: file.file_id,
  });
  if (!f.file_path || !/^[\w./-]+$/.test(f.file_path)) throw unavailable();
  if ((f.file_size ?? 0) > MAX_FILE) throw badRequest("STICKER_TOO_LARGE");
  const r = await get(`/file/bot${config.telegram.token}/${f.file_path}`);
  if (!r.ok) throw unavailable();
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > MAX_FILE) throw badRequest("STICKER_TOO_LARGE");
  return b;
}

const isWebp = (b: Buffer) =>
  b.subarray(0, 4).toString("latin1") === "RIFF" &&
  b.subarray(8, 12).toString("latin1") === "WEBP";
const isPng = (b: Buffer) => b.subarray(1, 4).toString("latin1") === "PNG";
const isJpeg = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8;
export const isPicture = (b: Buffer) => isWebp(b) || isPng(b) || isJpeg(b);

/** A real drawing-only animation: no outside pictures, no code. */
function checkAnimation(gz: Buffer) {
  const j = JSON.parse(
    gunzipSync(gz, { maxOutputLength: MAX_LOTTIE }).toString(),
  ) as { layers?: unknown; assets?: { p?: unknown; u?: unknown }[] };
  if (!Array.isArray(j.layers)) throw new Error("not an animation");
  if (j.assets?.some((a) => a.p || a.u)) throw new Error("has pictures");
}

async function one(s: TgSticker): Promise<Incoming | null> {
  const kind = s.is_animated ? "animated" : s.is_video ? "video" : "static";
  const data = await download(s);
  try {
    if (kind === "animated") checkAnimation(data);
    else if (kind === "video") {
      if (data.readUInt32BE(0) !== 0x1a45dfa3) return null;
    } else if (!isPicture(data)) return null;
  } catch {
    return null; // one broken sticker doesn't stop the pack
  }
  const still =
    // A light picture for the panels (an animation without one draws a frame).
    kind !== "static" && s.thumbnail ? await download(s.thumbnail) : null;
  const side = (n: number) => Math.min(1024, Math.max(1, Math.round(n) || 512));
  return {
    emoji: (s.emoji ?? "🙂").slice(0, 16),
    kind,
    width: side(s.width),
    height: side(s.height),
    data,
    still: still && isPicture(still) ? still : null,
    tint: s.needs_repainting === true,
  };
}

let last: Promise<unknown> = Promise.resolve();

/** One pack at a time: they are held in memory until they are complete. */
export function fetchPack(name: string) {
  const run = last.then(() => readPack(name));
  last = run.catch(() => undefined);
  return run;
}

async function readPack(name: string) {
  const set = await call<{
    name: string;
    title: string;
    sticker_type?: string;
    stickers: TgSticker[];
  }>("getStickerSet", { name });
  const list = set.stickers.slice(0, MAX_STICKERS);
  const out: (Incoming | null)[] = new Array(list.length).fill(null);
  let next = 0;
  let bytes = 0;
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      while (next < list.length) {
        const i = next++;
        const s = await one(list[i]!);
        bytes += (s?.data.length ?? 0) + (s?.still?.length ?? 0);
        if (bytes > MAX_PACK) throw badRequest("PACK_TOO_LARGE");
        out[i] = s;
      }
    }),
  );
  return {
    name: /^[A-Za-z0-9_]{1,64}$/.test(set.name) ? set.name : name,
    emoji: set.sticker_type === "custom_emoji",
    title: String(set.title).slice(0, 64) || name,
    stickers: out.filter((s): s is Incoming => !!s),
  };
}
