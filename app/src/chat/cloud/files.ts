import type { CloudMessage } from '@/api/endpoints';
import type { KV } from '../kv';
import { downloadCloudTo } from '../media/cloud-transfer';
import { deleteMedia } from '../media/storage';

/** Media up to this size downloads by itself (photos, voice, short videos). */
const AUTO_DOWNLOAD_BYTES = 15 * 1024 * 1024;

/** Attachments that are on this phone (server file id → local file). */
export class CloudFiles {
  private local = new Map<string, string>();
  private downloading = new Set<string>();

  constructor(
    private readonly userId: string,
    private readonly kv: KV,
    private readonly emit: () => void,
  ) {}

  async load() {
    for (const { key, value } of await this.kv.list<string>('cf:')) this.local.set(key.slice(3), value);
  }

  localOf(fid: string) {
    return this.local.get(fid);
  }

  isDownloading(fid: string) {
    return this.downloading.has(fid);
  }

  /** Sent from this phone: no need to download it again. */
  async keep(fid: string, local: string) {
    this.local.set(fid, local);
    await this.kv.set(`cf:${fid}`, local);
  }

  async drop(fid: string) {
    const local = this.local.get(fid);
    if (local) await deleteMedia(local).catch(() => undefined);
    this.local.delete(fid);
    await this.kv.del(`cf:${fid}`);
  }

  async wipe() {
    for (const local of this.local.values()) await deleteMedia(local).catch(() => undefined);
  }

  auto(m: CloudMessage) {
    const f = m.file;
    if (!f || m.viewed || f.once || f.kind === 'file' || f.kind === 'audio' || f.size > AUTO_DOWNLOAD_BYTES) return;
    if (this.local.has(f.id)) return;
    void this.fetch(f.id, f.mime);
  }

  async fetch(fid: string, mime: string): Promise<string | null> {
    const have = this.local.get(fid);
    if (have) return have;
    if (this.downloading.has(fid)) return null;
    this.downloading.add(fid);
    this.emit();
    try {
      const local = await downloadCloudTo(this.userId, `f-${fid}`, fid, mime);
      this.local.set(fid, local);
      await this.kv.set(`cf:${fid}`, local);
      return local;
    } catch {
      return null;
    } finally {
      this.downloading.delete(fid);
      this.emit();
    }
  }
}
