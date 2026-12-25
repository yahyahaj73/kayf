import { stickersApi } from '@/api/endpoints';
import type { Sticker, StickerPack } from '@/chat/kinds';
import type { KV } from '@/chat/kv';

const RECENT = 24;

/** «ملصقات»: my packs (on the account), what I used last and my favourites (on this phone). */
export class StickerStore {
  packs: StickerPack[] = [];
  recent: Sticker[] = [];
  favorites: Sticker[] = [];
  /** The server can fetch packs from links. */
  canImport = false;

  constructor(
    private readonly kv: KV,
    private readonly changed: () => void,
  ) {}

  async load() {
    this.packs = (await this.kv.get<StickerPack[]>('st:packs')) ?? [];
    this.recent = (await this.kv.get<Sticker[]>('st:recent')) ?? [];
    this.favorites = (await this.kv.get<Sticker[]>('st:fav')) ?? [];
  }

  async refresh() {
    try {
      const r = await stickersApi.mine();
      this.packs = r.packs;
      this.canImport = r.canImport;
      await this.kv.set('st:packs', this.packs);
      this.changed();
    } catch {
      /* offline: the saved list stays */
    }
  }

  has(pack: string) {
    return this.packs.some((p) => p.name === pack);
  }

  async import(link: string): Promise<StickerPack> {
    const { pack } = await stickersApi.import(link);
    await this.refresh();
    return pack;
  }

  async add(name: string) {
    await stickersApi.add(name);
    await this.refresh();
  }

  async remove(name: string) {
    await stickersApi.remove(name);
    await this.refresh();
  }

  used(s: Sticker) {
    this.recent = [s, ...this.recent.filter((x) => x.id !== s.id)].slice(0, RECENT);
    void this.kv.set('st:recent', this.recent);
    this.changed();
  }

  isFavorite(id: string) {
    return this.favorites.some((x) => x.id === id);
  }

  toggleFavorite(s: Sticker) {
    this.favorites = this.isFavorite(s.id) ? this.favorites.filter((x) => x.id !== s.id) : [s, ...this.favorites];
    void this.kv.set('st:fav', this.favorites);
    this.changed();
  }
}
