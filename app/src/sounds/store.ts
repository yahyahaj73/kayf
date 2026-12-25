import type { KV } from '@/chat/kv';
import type { EditSound } from '@/editor/types';
import { dropFile, keepSound, librarySoundUri } from './transfer';

/** «مفضلتي»: a library sound (its id) or one kept from a phone file / a friend's video. */
export interface SavedSound {
  key: string;
  title: string;
  seconds: number;
  id?: string;
  uri?: string;
}

/** «ملصقاتي»: cut out of my photos. */
export interface SavedSticker {
  uri: string;
  width: number;
  height: number;
}

export class SoundStore {
  favorites: SavedSound[] = [];
  stickers: SavedSticker[] = [];

  constructor(
    private readonly kv: KV,
    private readonly changed: () => void,
  ) {}

  async load() {
    this.favorites = (await this.kv.get<SavedSound[]>('sounds')) ?? [];
    this.stickers = (await this.kv.get<SavedSticker[]>('stickers')) ?? [];
  }

  isSaved(id: string | undefined) {
    return !!id && this.favorites.some((s) => s.id === id);
  }

  async save(s: { title: string; seconds: number; id?: string; uri?: string }) {
    if (this.isSaved(s.id)) return;
    const key = Math.random().toString(36).slice(2, 12);
    const uri = s.id || !s.uri ? undefined : await keepSound(s.uri, key);
    this.favorites = [{ key, title: s.title, seconds: s.seconds, id: s.id, uri }, ...this.favorites];
    await this.kv.set('sounds', this.favorites);
    this.changed();
  }

  async remove(key: string) {
    const s = this.favorites.find((x) => x.key === key);
    if (s?.uri) dropFile(s.uri);
    this.favorites = this.favorites.filter((x) => x.key !== key);
    await this.kv.set('sounds', this.favorites);
    this.changed();
  }

  /** The file to play / put in a video. */
  uriOf(s: { id?: string; uri?: string }): Promise<string> {
    return s.id ? librarySoundUri(s.id) : Promise.resolve(s.uri!);
  }

  async addSticker(s: SavedSticker) {
    this.stickers = [s, ...this.stickers].slice(0, 100);
    await this.kv.set('stickers', this.stickers);
    this.changed();
  }

  async removeSticker(s: SavedSticker) {
    dropFile(s.uri);
    this.stickers = this.stickers.filter((x) => x.uri !== s.uri);
    await this.kv.set('stickers', this.stickers);
    this.changed();
  }
}

/** «استخدم هذا الصوت»: the next photo / video starts with it. */
let next: EditSound | null = null;
export const setNextSound = (s: EditSound | null) => {
  next = s;
};
export const takeNextSound = () => {
  const s = next;
  next = null;
  return s;
};
