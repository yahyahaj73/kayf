import { cloudApi, CloudMemory } from '@/api/endpoints';
import { KV } from '../kv';
import { downloadCloudTo, uploadCloudLocal } from '../media/cloud-transfer';
import { keepPicked } from '../media/keep';
import { Picked } from '../media/types';
import type { Memory } from '../engine/memories';

/**
 * «ذكرياتي» on the server (cloud chats): every device of the account sees
 * them. Each one is downloaded to the phone once (`local` is '' until then).
 */
export class CloudMemoryStore {
  private items: (Memory & { fileId: string | null })[] = [];
  private local = new Map<string, string>();
  private fetching = new Set<string>();

  constructor(
    private readonly userId: string,
    private readonly kv: KV,
    private readonly changed: () => void,
  ) {}

  async load() {
    for (const { key, value } of await this.kv.list<string>('cml:')) this.local.set(key.slice(4), value);
    const cached = await this.kv.get<CloudMemory[]>('cmem');
    if (cached) this.set(cached);
  }

  private set(list: CloudMemory[]) {
    this.items = list
      .filter((m) => m.kind !== 'text')
      .map((m) => ({
        id: m.id,
        at: m.at,
        kind: m.kind === 'video' ? 'video' : 'image',
        mime: m.mime ?? (m.kind === 'video' ? 'video/mp4' : 'image/jpeg'),
        width: m.width,
        height: m.height,
        duration: m.duration,
        local: this.local.get(m.id) ?? '',
        fileId: m.fileId,
      }));
    for (const m of this.items) if (!m.local && m.fileId) void this.fetch(m.id, m.fileId, m.mime);
  }

  private async fetch(id: string, fileId: string, mime: string) {
    if (this.fetching.has(id)) return;
    this.fetching.add(id);
    try {
      const local = await downloadCloudTo(this.userId, `mem-${id}`, fileId, mime);
      this.local.set(id, local);
      await this.kv.set(`cml:${id}`, local);
      this.items = this.items.map((m) => (m.id === id ? { ...m, local } : m));
      this.changed();
    } catch {
      /* offline: tried again on the next refresh */
    } finally {
      this.fetching.delete(id);
    }
  }

  async refresh() {
    try {
      const { memories } = await cloudApi.memories();
      await this.kv.set('cmem', memories);
      this.set(memories);
      this.changed();
    } catch {
      /* offline */
    }
  }

  list(): Memory[] {
    return [...this.items].sort((a, b) => b.at - a.at);
  }

  get(id: string) {
    return this.items.find((m) => m.id === id) ?? null;
  }

  async add(p: Picked, at = Date.now()): Promise<Memory> {
    const local = await keepPicked(this.userId, `mem-new-${at}`, p);
    const fileId = await uploadCloudLocal(local, p.info.mime);
    const kind = p.info.kind === 'video' ? 'video' : 'image';
    const { id } = await cloudApi.addMemory({
      kind,
      fileId,
      mime: p.info.mime,
      width: p.info.width,
      height: p.info.height,
      duration: p.info.duration,
      at,
    });
    this.local.set(id, local);
    await this.kv.set(`cml:${id}`, local);
    const m = {
      id,
      at,
      kind,
      mime: p.info.mime,
      width: p.info.width,
      height: p.info.height,
      duration: p.info.duration,
      local,
      fileId,
    } as const;
    this.items = [m, ...this.items];
    this.changed();
    return m;
  }

  async remove(id: string) {
    await cloudApi.deleteMemory(id).catch(() => undefined);
    this.items = this.items.filter((m) => m.id !== id);
    this.changed();
  }
}
