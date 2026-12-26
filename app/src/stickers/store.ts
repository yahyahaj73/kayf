import { stickersApi } from '@/api/endpoints';
import type { Sticker, StickerPack, SuggestedPack } from '@/chat/kinds';
import type { KV } from '@/chat/kv';
import type { EmojiRef } from '@/emoji/entities';

const RECENT = 24;
const RECENT_EMOJI = 35;

/**
 * «ملصقات» and «الإيموجي المميز»: my packs (on the account), what the administration
 * suggests, what I used last and my favourites (on this phone).
 */
export class StickerStore {
  packs: StickerPack[] = [];
  /** «اقتراحات شات كيف». */
  suggested: SuggestedPack[] = [];
  recent: Sticker[] = [];
  favorites: Sticker[] = [];
  /** Used last: the owner's emoji, and the phone's own. */
  recentEmoji: EmojiRef[] = [];
  recentPlain: string[] = [];
  /** Withdrawn by the administration: never shown again. */
  private gone = new Set<string>();

  constructor(
    private readonly kv: KV,
    private readonly changed: () => void,
  ) {}

  async load() {
    this.packs = (await this.kv.get<StickerPack[]>('st:packs')) ?? [];
    this.suggested = (await this.kv.get<SuggestedPack[]>('st:suggested')) ?? [];
    this.recent = (await this.kv.get<Sticker[]>('st:recent')) ?? [];
    this.favorites = (await this.kv.get<Sticker[]>('st:fav')) ?? [];
    this.recentEmoji = (await this.kv.get<EmojiRef[]>('st:recentE')) ?? [];
    this.recentPlain = (await this.kv.get<string[]>('st:recentP')) ?? [];
    this.gone = new Set((await this.kv.get<string[]>('st:gone')) ?? []);
  }

  async refresh() {
    try {
      const r = await stickersApi.mine();
      this.packs = r.packs;
      this.suggested = r.suggested ?? [];
      this.gone = new Set(r.gone ?? []);
      const here = (s: { id: string }) => !this.gone.has(s.id);
      this.recent = this.recent.filter(here);
      this.favorites = this.favorites.filter(here);
      this.recentEmoji = this.recentEmoji.filter(here);
      await Promise.all([
        this.kv.set('st:packs', this.packs),
        this.kv.set('st:suggested', this.suggested),
        this.kv.set('st:gone', [...this.gone]),
        this.kv.set('st:recent', this.recent),
        this.kv.set('st:fav', this.favorites),
        this.kv.set('st:recentE', this.recentEmoji),
      ]);
      this.changed();
    } catch {
      /* offline: the saved list stays */
    }
  }

  isGone(id: string) {
    return this.gone.has(id);
  }

  has(pack: string) {
    return this.packs.some((p) => p.name === pack);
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

  /** An emoji put in a message or on one. */
  usedEmoji(e: EmojiRef | string) {
    if (typeof e === 'string') {
      this.recentPlain = [e, ...this.recentPlain.filter((x) => x !== e)].slice(0, RECENT_EMOJI);
      void this.kv.set('st:recentP', this.recentPlain);
    } else {
      this.recentEmoji = [e, ...this.recentEmoji.filter((x) => x.id !== e.id)].slice(0, RECENT_EMOJI);
      void this.kv.set('st:recentE', this.recentEmoji);
    }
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
