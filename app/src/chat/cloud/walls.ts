import { CloudWall, cloudApi } from '@/api/endpoints';
import { SHARED, Wallpaper, WallpaperStore } from '../engine/wallpapers';
import { KV } from '../kv';
import { downloadCloudTo, uploadCloudLocal } from '../media/cloud-transfer';
import { deleteMedia, mediaUri, saveMedia } from '../media/storage';

/**
 * «خلفية المحادثة» for both sides: what friends put on my side of our chats.
 * It shows at once; «اعتماد» keeps it, «إزالة» brings back my own.
 */
export class SharedWalls {
  private list: CloudWall[] = [];
  private photos = new Map<string, Promise<string>>();

  constructor(
    private readonly userId: string,
    private readonly kv: KV,
    private readonly mine: WallpaperStore,
    private readonly changed: () => void,
  ) {
    mine.shared = {
      get: (peer) => this.wallpaper(peer),
      uri: (fileId) => this.photo(fileId),
    };
  }

  async load() {
    this.list = (await this.kv.get<CloudWall[]>('cwalls')) ?? [];
  }

  async refresh() {
    try {
      this.list = (await cloudApi.walls()).walls;
      await this.kv.set('cwalls', this.list);
      this.changed();
    } catch {
      /* offline: what is stored stays */
    }
  }

  of(peer: string): CloudWall | null {
    return this.list.find((w) => w.peer === peer) ?? null;
  }

  private wallpaper(peer: string): Wallpaper | null {
    const w = this.of(peer)?.wall;
    if (!w) return null;
    return w.kind === 'photo' ? { kind: 'photo', id: SHARED + w.fileId, dim: w.dim } : w;
  }

  private photo(fileId: string): Promise<string | null> {
    let p = this.photos.get(fileId);
    if (!p) {
      p = downloadCloudTo(this.userId, `wall-${fileId}`, fileId, 'image/jpeg').then(mediaUri);
      this.photos.set(fileId, p);
      // Offline: tried again the next time the chat opens.
      p.catch(() => this.photos.delete(fileId));
    }
    return p.catch(() => null);
  }

  /** Puts one of my wallpapers on the friend's side too. */
  async send(peer: string, w: Wallpaper) {
    if (w.kind !== 'photo') return void (await cloudApi.sendWall(peer, w));
    if (w.id.startsWith(SHARED)) return; // it is the friend's own
    const bytes = await this.mine.photoBytes(w.id);
    if (!bytes) throw new Error('NO_PHOTO');
    const local = await saveMedia(this.userId, `wall-out-${w.id}`, bytes, 'image/jpeg');
    try {
      const fileId = await uploadCloudLocal(local, 'image/jpeg');
      await cloudApi.sendWall(peer, { kind: 'photo', fileId, dim: w.dim });
    } finally {
      await deleteMedia(local);
    }
  }

  async keep(peer: string) {
    const w = this.of(peer);
    if (!w) return;
    await cloudApi.keepWall(peer, w.id);
    await this.refresh();
  }

  /** Mine again (also when I choose one myself). */
  async drop(peer: string) {
    if (!this.of(peer)) return;
    await cloudApi.dropWall(peer);
    await this.refresh();
  }
}
