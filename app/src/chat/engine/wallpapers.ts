import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { fromBase64, randomId, toBase64 } from '@/crypto/random';
import { KV } from '../kv';

/**
 * My own chat wallpapers (kept on this phone, in the encrypted store). What a
 * friend put on my side comes from `shared` (cloud/walls.ts) and goes first. A default for every chat («إعدادات المحادثة») and an
 * override per chat (⋮ menu). Gallery photos are stored encrypted too.
 */
export type Wallpaper =
  | { kind: 'gradient'; colors: [string, string] }
  | { kind: 'design'; key: string }
  | { kind: 'photo'; id: string; dim: number };

/** Photo ids of wallpapers that came from the friend: this + the file's id. */
export const SHARED = 'cloud:';

const DEFAULT_KEY = 'wall:default';
const chatKey = (peer: string) => `wall:chat:${peer}`;
const imgKey = (id: string) => `wall:img:${id}`;

export class WallpaperStore {
  private walls = new Map<string, Wallpaper>();
  private uris = new Map<string, string>();

  /** The friend's wallpaper for this chat, if there is one. */
  shared: { get(peer: string): Wallpaper | null; uri(id: string): Promise<string | null> } | null = null;

  constructor(
    private readonly kv: KV,
    private readonly changed: () => void,
  ) {}

  async load() {
    for (const { key, value } of await this.kv.list<Wallpaper>('wall:')) {
      if (key === DEFAULT_KEY || key.startsWith('wall:chat:')) this.walls.set(key, value);
    }
  }

  /** What this chat shows: the friend's, else its own wallpaper, else the default, else none. */
  resolved(peer: string): Wallpaper | null {
    return this.shared?.get(peer) ?? this.walls.get(chatKey(peer)) ?? this.walls.get(DEFAULT_KEY) ?? null;
  }

  /** The stored value for one chat (`peer`) or the default (`null`). */
  get(peer: string | null): Wallpaper | null {
    return this.walls.get(peer ? chatKey(peer) : DEFAULT_KEY) ?? null;
  }

  async set(peer: string | null, w: Wallpaper | null) {
    const key = peer ? chatKey(peer) : DEFAULT_KEY;
    const old = this.walls.get(key);
    if (w) {
      this.walls.set(key, w);
      await this.kv.set(key, w);
    } else {
      this.walls.delete(key);
      await this.kv.del(key);
    }
    // A photo nobody uses any more is deleted.
    if (old?.kind === 'photo' && ![...this.walls.values()].some((x) => x.kind === 'photo' && x.id === old.id)) {
      await this.kv.del(imgKey(old.id));
      this.uris.delete(old.id);
    }
    this.changed();
  }

  async savePhoto(bytes: Uint8Array): Promise<string> {
    const id = randomId(12);
    await this.kv.set(imgKey(id), toBase64(bytes));
    return id;
  }

  /** The stored photo itself (to send it to the friend). */
  async photoBytes(id: string): Promise<Uint8Array | null> {
    const b64 = await this.kv.get<string>(imgKey(id));
    return b64 ? fromBase64(b64) : null;
  }

  /** A displayable URI for a stored wallpaper photo (cached for the session). */
  async photoUri(id: string): Promise<string | null> {
    const known = this.uris.get(id);
    if (known) return known;
    if (id.startsWith(SHARED)) return (await this.shared?.uri(id.slice(SHARED.length))) ?? null;
    const b64 = await this.kv.get<string>(imgKey(id));
    if (!b64) return null;
    const bytes = fromBase64(b64);
    let uri: string;
    if (Platform.OS === 'web') {
      uri = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/jpeg' }));
    } else {
      const f = new File(Paths.cache, `wall-${id}.jpg`);
      if (!f.exists) {
        f.create();
        await f.write(bytes);
      }
      uri = f.uri;
    }
    this.uris.set(id, uri);
    return uri;
  }

  /** «حذف حسابي» / sign-out wipe: cached photo files go too. */
  clearCache() {
    if (Platform.OS === 'web') return;
    for (const id of this.uris.keys()) {
      const f = new File(Paths.cache, `wall-${id}.jpg`);
      if (f.exists) f.delete();
    }
    this.uris.clear();
  }
}
